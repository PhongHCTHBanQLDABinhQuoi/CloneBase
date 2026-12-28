# Quản lý Tài sản

> Dành cho: toàn thể cán bộ, viên chức (xem và nhận tài sản đang giữ, báo hỏng/mất); trưởng/phó phòng; lãnh đạo xem toàn cơ quan; thành viên và tổ trưởng tổ kiểm kê; cán bộ quản lý tài sản công (Phòng Hành chính – Tổng hợp)
> Vào ở đâu: thanh bên trái → nhóm **Văn phòng & Điều hành** → **Tài sản** (`/assets`) — hoặc quét tem QR trên tài sản để mở thẳng `/assets/code/<mã>`

## Làm được gì

Phân hệ **Quản lý Tài sản** giúp quản lý sổ tài sản cố định (TSCĐ) và công cụ dụng cụ (CCDC) từ khi ghi tăng, cấp phát, điều chuyển, thu hồi, sửa chữa/bảo dưỡng định kỳ đến thanh lý. Mỗi cán bộ xem được tài sản mình đang giữ, xác nhận hoặc từ chối nhận bàn giao, và gửi báo hỏng/mất trực tiếp tới Phòng Hành chính – Tổng hợp.

Phòng Hành chính – Tổng hợp và tổ kiểm kê có thể lập và in biên bản theo đúng 6 thể thức nghiệp vụ khổ A4, in tem QR, quét mã kiểm kê tài sản, chốt hao mòn năm, nhập hàng loạt từ tệp CSV, quản lý danh mục, cấu hình và thêm trường tùy biến cho tài sản.

## Các việc thường làm

### 1. Xác nhận hoặc từ chối nhận bàn giao tài sản

- Bước 1: Mở thẻ **Của tôi** (`/assets?tab=mine`). Nếu có tài sản chờ nhận, đầu trang hiện khung **Chờ bạn xác nhận đã nhận bàn giao (N)**.
- Bước 2: Bấm **Biên bản** nếu muốn xem hoặc in biên bản khổ A4 trước khi nhận.
- Bước 3: Bấm **Xác nhận đã nhận**, điền **Tình trạng tài sản khi nhận** (nếu cần) rồi bấm **Xác nhận đã nhận**; hoặc bấm **Từ chối**, **bắt buộc** nhập **Lý do** rồi bấm **Từ chối nhận**.

> Lưu ý: Bạn cũng có thể bấm **Xác nhận đã nhận** ngay trong ngăn kéo **Chi tiết tài sản** (khi còn nhãn **Chờ xác nhận**) hoặc nút **Xác nhận** trong chi tiết biên bản.

### 2. Báo hỏng hoặc báo mất tài sản

- Bước 1: Tại thẻ **Của tôi**, ở bảng **Tài sản tôi đang giữ**, bấm **Báo hỏng / mất** trên dòng tài sản (hoặc mở **Chi tiết tài sản** → **Báo hỏng / mất**, hoặc bấm **Lập biên bản** → chọn **Báo hỏng / mất**).
- Bước 2: Điền **Ngày phát hiện \***, **Tài sản \***, mục **Báo \*** (**Tài sản bị hỏng** hoặc **Tài sản bị mất**), **Mô tả tình trạng hỏng / hoàn cảnh mất \*** (bắt buộc), **Ghi chú** và **Ảnh, tài liệu kèm theo** (nếu có).
- Bước 3: Bấm **Gửi báo cáo** để chuyển Phòng Hành chính – Tổng hợp xác nhận.
- Bước 4: Theo dõi kết quả ở bảng **Báo hỏng / mất tôi đã gửi**. Khi chưa được xử lý, có thể mở biên bản và bấm **Rút báo cáo**.

### 3. Tra cứu Sổ tài sản, quét mã QR, in tem và xuất CSV

- Bước 1: Mở thẻ **Sổ tài sản** (`/assets?tab=list`), xem 4 ô tổng hợp: **Số tài sản (theo lọc)**, **Nguyên giá**, **Hao mòn lũy kế**, **Giá trị còn lại**.
- Bước 2: Gõ từ khóa vào ô **Tìm mã, tên, số seri, quy cách, ghi chú...** hoặc lọc theo **Tình trạng** (mặc định **Đang trên sổ**), **Phân loại**, **Loại tài sản**, **Phòng sử dụng**, **Người sử dụng**, **Địa điểm**, **Nguồn**, **Phạm vi**, **Sắp xếp**, hoặc tích **Đến hạn bảo dưỡng**.
- Bước 3: Muốn tra nhanh một mã, quét hoặc gõ vào ô **Quét / nhập mã tài sản rồi Enter** rồi bấm **Tra mã**.
- Bước 4: Tích chọn nhiều dòng để thao tác nghiệp vụ hàng loạt hoặc in tem riêng. Chọn **2 cột tem** / **3 cột tem** / **4 cột tem**, bật/tắt **In tên người dùng**, rồi bấm **In tem QR**. Bấm **CSV** để tải tệp dữ liệu theo bộ lọc đang xem.

### 4. Ghi tăng, sửa thông tin, đổi ảnh, đổi tình trạng và xóa ghi nhầm

- **Ghi tăng:** bấm **Ghi tăng tài sản** ở đầu trang → điền 4 nhóm thông tin (**Thông tin tài sản**, **Nguyên giá, nguồn, hao mòn**, **Sử dụng** — để trống nếu nhập kho, **Bảo dưỡng định kỳ**), **Thông tin bổ sung** (nếu đã tạo trường tùy biến), **Ảnh tài sản (1 ảnh)** và **Chứng từ** → bấm **Ghi tăng**.
- **Sửa chi tiết:** bấm vào dòng tài sản mở ngăn kéo **Chi tiết tài sản** (5 thẻ con: **Thông tin**, **Hao mòn**, **Biến động**, **Lịch sử**, **Tệp & trao đổi**). Ở thẻ **Thông tin** có thể bấm **Đổi ảnh** / **Thêm ảnh tài sản**, bấm **Sửa** trong khối **Thông tin bổ sung** để cập nhật trường tùy biến, hoặc bấm **In tem**, **Tải PNG**, **Tải SVG**. Ở chân ngăn kéo có **Đổi tình trạng**, **Sửa**, **Xóa** (chỉ xóa tài sản ghi nhầm chưa có biến động/chốt hao mòn).

> Lưu ý: Không sửa **Phòng sử dụng** hay **Người sử dụng** trong hộp **Sửa** để giao nhận thực tế — phải lập biên bản **Cấp phát**, **Điều chuyển** hoặc **Thu hồi**. Khi sửa mã tài sản, bắt buộc **in lại tem QR** mới.

### 5. Lập biên bản và xử lý biến động

- Bước 1: Bấm **Lập biên bản** (hoặc chọn nhiều tài sản ở **Sổ tài sản** / mở chi tiết tài sản).
- Bước 2: Chọn **Nghiệp vụ \*** (**Cấp phát**, **Điều chuyển**, **Thu hồi**, **Sửa chữa / bảo dưỡng**, **Thanh lý**, **Báo hỏng / mất**), ngày tương ứng và chọn tài sản (gõ tìm hoặc dán nhiều mã rồi bấm **Thêm theo mã**).
- Bước 3: Điền các thông tin riêng theo nghiệp vụ (người nhận/giao, phòng nhận, kho thu hồi, đơn vị sửa chữa và tùy chọn **Giao việc theo dõi cho**, số quyết định thanh lý, hình thức thanh lý, giá trị thu hồi/chi phí), đính kèm tệp rồi bấm **Lập biên bản**.
- Bước 4: Theo dõi tại thẻ **Biến động** (`/assets?tab=moves`). Bấm vào dòng mở ngăn kéo chi tiết để bấm **In biên bản** (khổ A4), **Sửa**, **Hủy biên bản** / **Rút báo cáo**, **Từ chối**, **Xác nhận** (cán bộ HCTH xác nhận thay khi đã ký giấy sẽ điền sẵn **Đã ký biên bản giấy**), hoặc **Hoàn thành** (cho phiếu sửa chữa/bảo dưỡng, có tùy chọn **Đề nghị thanh lý** khi chọn **Không sửa được**).

### 6. Tổ chức và thực hiện kiểm kê

- **Tạo đợt:** tại thẻ **Kiểm kê** (`/assets?tab=audits`), người quản lý bấm **Tạo đợt kiểm kê**, nhập **Tên đợt kiểm kê \***, **Ngày kiểm kê**, **Phân loại**, **Tổ trưởng**, **Thành viên tổ**, phạm vi phòng/loại/địa điểm → bấm **Tạo đợt**.
- **Ghi nhận thực tế:** mở chi tiết đợt đang ở trạng thái **Đang kiểm**.
  - Chọn **Có** hoặc **Hỏng**, đặt con trỏ vào ô **Quét / nhập mã rồi Enter**, quét mã và nhấn `Enter` (hoặc bấm **Ghi nhận**).
  - Bấm trực tiếp nút **Có**, **Hỏng**, **Không**, **Sửa** hoặc điền thẳng cột **SL thực tế** trên từng dòng.
  - Nếu gặp tài sản chưa có trên sổ, bấm **Thêm tài sản thừa**.
- **In và chốt đợt:** bấm **CSV** hoặc **In biên bản** (khổ A4 ngang). Tổ trưởng hoặc người quản lý tài sản bấm **Chốt đợt**, nhập **Kết luận**, chọn cập nhật tài sản hỏng sang tình trạng **Hỏng** (nếu cần), rồi xác nhận.

### 7. Xem báo cáo, chốt hao mòn năm, nhập CSV và cấu hình

- **Báo cáo & Hao mòn năm:** mở thẻ **Báo cáo** (`/assets?tab=reports`), chọn 1 trong 5 báo cáo con (**Tổng hợp**, **Sổ TSCĐ**, **Sổ CCDC**, **Tăng / giảm**, **Hao mòn năm**), lọc theo năm/phòng/loại/nguồn rồi bấm **CSV** hoặc **In**. Ở mục **Hao mòn năm**, người quản lý bấm **Chốt năm `<năm>`** (không chốt được năm chưa đến) hoặc **Hủy chốt**.
- **Nhập CSV:** ở thẻ **Nhập CSV**, bấm **Tải tệp mẫu CSV** hoặc **Mẫu Excel**, lưu dữ liệu theo định dạng **CSV UTF-8** (ngày `dd/mm/yyyy`, bắt buộc có **Tên tài sản** và **Loại tài sản**), chọn tệp → bấm **Kiểm tra** → xem trước và xử lý dòng lỗi → bấm **Nhập `<N>` tài sản**.
- **Danh mục & Cấu hình:** ở thẻ **Danh mục** quản lý **Loại tài sản**, **Địa điểm**, **Nguồn hình thành** (mục đang có tài sản không xóa được, chỉ tắt **Đang dùng**). Ở thẻ **Cấu hình**, bấm **Sửa cấu hình** để chỉnh mẫu mã, quy tắc hao mòn năm đầu, ngưỡng nguyên giá TSCĐ, số ngày nhắc bảo dưỡng, kho mặc định, địa chỉ in trên mã QR và địa danh ghi trên biên bản; bên dưới quản lý **Trường tùy biến tài sản** (**Thêm trường**, **Sửa**, **Xóa** với 5 kiểu dữ liệu).

## Ai thấy được gì

- **Cán bộ, viên chức**: thấy 2 thẻ **Của tôi** và **Biến động** (chỉ các tài sản mình giữ và biên bản liên quan đến mình); được xác nhận/từ chối nhận bàn giao, báo hỏng/mất và rút báo cáo chưa xử lý.
- **Trưởng / phó phòng**: thấy thêm **Sổ tài sản** và **Báo cáo**, nhưng số liệu tự giới hạn trong phạm vi tài sản mình giữ và phòng mình quản lý; chỉ xem, không ghi tăng/lập biên bản/chốt hao mòn.
- **Lãnh đạo có quyền xem toàn bộ**: thấy **Của tôi**, **Sổ tài sản**, **Biến động**, **Kiểm kê**, **Báo cáo** toàn cơ quan ở chế độ chỉ xem, lọc, in và xuất CSV.
- **Tổ kiểm kê**: thấy thẻ **Kiểm kê** với các đợt được phân công, được quét mã và nhập kết quả khi đợt đang mở; riêng **Tổ trưởng** được bấm **Chốt đợt**.
- **Cán bộ quản lý tài sản công (Phòng HCTH)**: thấy đủ cả 8 thẻ và thực hiện toàn bộ nghiệp vụ ghi tăng, sửa, xóa ghi nhầm, lập/xử lý biên bản, xác nhận thay khi ký giấy, chốt hao mòn, nhập CSV, quản lý danh mục và cấu hình.

## Khi gặp trục trặc

- **Quét mã QR báo “Không tìm thấy tài sản tương ứng với mã này.”**: kiểm tra lại mã; nếu vừa đổi mã tài sản hoặc đổi **Địa chỉ hệ thống in trên mã QR** trong cấu hình thì phải in lại tem mới. Bấm **Về sổ tài sản** để quay lại.
- **Không thấy nút nghiệp vụ trên chi tiết tài sản**: tài sản có thể đang có biên bản chờ xác nhận (nhãn **Chờ nhận**). Hãy hoàn tất hoặc hủy biên bản chờ trước.
- **Bị chặn khi lập biên bản**: tài sản đã ghi giảm/thanh lý, đang sửa chữa, đã báo hỏng trùng hoặc cấp phát tài sản đang có người giữ (phải dùng **Điều chuyển** hoặc **Thu hồi**).
- **“Tệp không phải UTF-8 — trong Excel chọn "CSV UTF-8".”**: mở lại tệp trong Excel và chọn lưu đúng định dạng **CSV UTF-8**.
- **“Mục đang có tài sản chỉ có thể ngừng sử dụng.”**: không thể xóa danh mục đang gắn tài sản — bấm **Sửa** và tắt ô **Đang dùng**.
- **“Không chốt được năm chưa đến.”**: chỉ chốt hao mòn được từ năm hiện tại trở về trước.
- **“Còn N tài sản chưa kiểm.”** khi chốt đợt kiểm kê: kiểm nốt hoặc tích **Vẫn chốt dù còn tài sản chưa kiểm**.
- **“Chỉ hiện 500 biên bản mới nhất…”**: thu hẹp khoảng **Từ ngày**, **Đến ngày** hoặc nhập từ khóa ở thẻ **Biến động** để tìm biên bản cũ hơn.
- **Một số tính năng nâng cao chưa có**: nhập trực tiếp tệp Excel `.xlsx` (hiện cần lưu CSV UTF-8), kho linh kiện/vật tư tiêu hao, nhắc lịch bảo dưỡng định kỳ tự động, nối thẳng đề xuất mua sắm sang ghi tăng tài sản, quét mã bằng camera điện thoại khi kiểm kê và xuất Excel `.xlsx` cho báo cáo.
