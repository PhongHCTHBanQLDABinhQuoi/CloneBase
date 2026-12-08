# CÁC VẤN ĐỀ CẦN PHÒNG HCTH / BAN GIÁM ĐỐC QUYẾT ĐỊNH

Trong quá trình xây dựng, nhóm phát triển gặp một số điểm mà quy định nội bộ chưa thống nhất hoặc chưa nêu rõ. Hệ thống đang áp dụng phương án mặc định ghi ở cột 3. Đa số điểm chỉnh được trong phần cấu hình, không cần sửa mã nguồn.

## A. Mâu thuẫn giữa các văn bản nội bộ
| # | Vấn đề | Hệ thống đang áp dụng | Nơi điều chỉnh |
|---|---|---|---|
| 1 | Nghỉ phép năm phải nộp đơn trước: **03 ngày làm việc** (Nội quy – QĐ 14, Điều 5) hay **01 ngày làm việc** (Hướng dẫn chấm điểm – QĐ 09, Điều 4.1.a(ii)) | 03 ngày, có ghi chú cảnh báo trên form | Nghỉ phép → Loại nghỉ → "Số ngày phải nộp trước" |
| 2 | Mẫu 1B nhóm "Năng lực và kỹ năng": Quy chế ghi **20 điểm**, Mẫu in **19 điểm** (7+6+6) | 7+6+6 = 19 (tổng phiếu 99), có cảnh báo trên phiếu | Cần sửa bộ tiêu chí `server/modules/kpi/criteria.js` khi Ban quyết định |

## B. Đánh giá, xếp loại (QĐ 09)
| # | Vấn đề | Hệ thống đang áp dụng |
|---|---|---|
| 3 | Chấm theo tháng (Hướng dẫn) hay theo quý (Quy chế Điều 10) | Chấm hằng tháng, tổng hợp quý = bình quân 3 tháng |
| 4 | Thứ tự áp dụng khi vừa bị phê bình vừa bị hạ bậc | Áp trần do phê bình trước, rồi mới hạ bậc |
| 5 | Mức "trừ 01 điểm/lần" của Mẫu 1B có áp cho mọi hành vi (kể cả nghỉ không phép cả ngày)? Các căn cứ hạ bậc có áp cho nhóm hỗ trợ, phục vụ? | Có áp |
| 6 | Văn bản phê bình đối với người ký nháy, Trưởng phòng, PGĐ, GĐ liên đới có tính là "bị phê bình" của chính người đó (chặn HTXS)? | Mặc định có; người ghi sổ bỏ chọn được |
| 7 | Phó Giám đốc có quyền phê duyệt kết quả đánh giá? | Có (vai trò Ban Giám đốc có quyền `kpi.approve`); sửa tại Quản trị → Vai trò & Phân quyền |
| 8 | Người mới vào làm giữa quý | Chia bình quân theo số tháng có kết quả, kèm ghi chú |
| 9 | Trễ hạn công việc dưới 1 ngày làm việc | Tính là 1 ngày (mức trừ 0,5 điểm) |

## C. Quy trình nghiệp vụ
| # | Vấn đề | Hệ thống đang áp dụng |
|---|---|---|
| 10 | Thời hạn "03 ngày làm việc" (nộp đơn đột xuất, kiến nghị kết quả đánh giá) tính từ ngày nào | Từ ngày kế tiếp sau ngày sự kiện (BLDS Điều 147) |
| 11 | Thâm niên phép năm | Số năm công tác đủ tính đến 31/12 của năm xét; cần nhập "Ngày vào làm" cho từng người |
| 12 | Đề xuất bị trả lại, khi gửi lại | Duyệt lại từ bước đầu |
| 13 | Hai bước duyệt liền nhau trùng người | Gộp làm một |
| 14 | Người duyệt bị khóa tài khoản khi đề xuất đang chờ | Chuyển Giám đốc |
| 15 | Ai được đăng bài loại "Tin" trên Bảng tin | Người có quyền `news.post` (Ban Giám đốc, trưởng/phó phòng, Tổ chức – Nhân sự, Văn thư); mọi người đều đăng được hỏi – đáp và sáng kiến |
| 16 | Dãy số riêng cho văn bản mật trùng ký hiệu với văn bản thường | Bỏ qua số trùng để số + ký hiệu là duy nhất trong năm (NĐ 30, Điều 15) |
| 17 | Văn bản đến tự đóng khi công việc liên kết hoàn thành? | Không tự đóng; hệ thống nhắc người chủ trì và văn thư bấm "Hoàn thành xử lý" kèm văn bản trả lời |

## E. Cấu hình chuyển từ Base cần xác nhận (đợt bổ sung 07/12/2026)
| # | Vấn đề | Hệ thống đang áp dụng |
|---|---|---|
| 18 | Bước PGĐ trong Phiếu trình/Phiếu trình Công văn (Base: điều kiện "nhóm 1005040") | Người trình thuộc P.QLCTXD → PGĐ Nông Quốc Hùng; khối Bồi thường chưa có bước PGĐ Lương Quí Hoà |
| 19 | Ngưỡng chi phí Yêu cầu sửa chữa IT | 5.000.000 đ: ≤ ngưỡng → Lư Vĩnh Phúc; > ngưỡng → Lê Ngọc Bích → Giám đốc |
| 20 | "Nhân viên phòng phối hợp" trong Phiếu trình Công văn | Bước tự chọn (không bắt buộc, tối đa 3 người) trước bước Phòng phối hợp |
| 21 | Bộ đếm & SLA các loại đề xuất | Bật bộ đếm cho Phiếu trình, Phiếu trình Công văn; SLA 8 giờ (16 giờ cho Dự thảo VB trả lời đơn); SLA tính theo giờ làm việc |
| 22 | Người phụ trách từng bước của 13 quy trình (trên Base đều là "admin") | Bước Tổ BT → người tạo phiếu; Tổ Pháp chế → Trần Thị Hiền; KH-TC → Lê Ngọc Bích; HCTH → Lư Vĩnh Phúc / Nguyễn Tuấn Kiệt; bước P.KTHT (cơ quan ngoài) → người tạo phiếu theo dõi |
| 23 | Danh sách lựa chọn của quy trình bồi thường (loại đất, pháp lý, tài sản, tình trạng người dân, đo đạc, TĐC, BGMB) | Lấy đúng theo Base; cờ bắt buộc và thời hạn bước là ước lượng |
| 24 | Chuyển tiếp giữa quy trình | 3A → 3B, 4A; 3B → 4A; thêm Duyệt mua sắm → Thanh toán hóa đơn; Kiểm duyệt HĐ → Thanh toán HĐ mua bán |
| 25 | Địa điểm Chào cờ, Họp cơ quan (≈ 90 người) | Ghi tạm "Trụ sở Ban QLDA"; Họp cán bộ quản lý: Phòng họp lớn |
| 26 | Phản hồi tham dự của cuộc họp lặp lại | Mặc định "Tham dự", ai vắng tự báo từng lần |

## D. Dữ liệu cần bổ sung trước khi vận hành
> **Cập nhật 07/12/2026:** đã thu thập cơ cấu 13 nhóm, 93 nhân sự (chức danh, quản lý trực tiếp) từ Base Account → `data/import/nhan-su-tu-base.csv`; tên 02 Phó Giám đốc: Nông Quốc Hùng, Lương Quí Hoà. Xem `06-KHAO-SAT-THUC-TE-BASE.md`.

- Họ tên 03 Phó Giám đốc (đang là tài khoản tạm `pgd.qlctxd`, `pgd.phapche`, `pgd.boithuong`).
- Nhân sự Phòng KH-TC, Phòng QLCTXD, Phòng BT&PTQĐ; trưởng/phó các phòng này (quyết định người duyệt nghỉ phép, đề xuất). Hiện bước "Phòng KH-TC kiểm tra hồ sơ" trong quy trình thanh toán tạm giao bà Lê Ngọc Bích.
- Ngày vào làm, ngày sinh, giới tính (tính phép thâm niên, báo cáo cơ cấu).
- Lịch nghỉ Tết Nguyên đán, Giỗ Tổ Hùng Vương, nghỉ bù năm 2026–2027.
- Ảnh chụp màn hình tài khoản Base đang dùng (danh sách tại Mục 7 của `01-KHAO-SAT-PHAN-TICH.md`) để đối chiếu, bổ sung chức năng còn thiếu.

## F. Phân hệ đợt 2 — cần Phòng HCTH xác nhận (07/12/2026)

### F1. Chấm công – Phân ca
1. Số công ca bảo vệ: đang đặt ca 12 giờ (ngày/đêm) = 1 công, ca 24 giờ = 2 công (sửa được trong danh mục ca).
2. Ngưỡng đi muộn N phút: muộn quá N phút thì tính đủ số phút từ giờ vào ca; mặc định N = 0.
3. Đơn nghỉ/công tác nửa buổi: đang miễn đi muộn/về sớm cả ngày. QĐ 09 chỉ miễn phần thời gian có đơn — có tùy chọn trong Thiết lập để chuyển sang cách này.
4. Thiếu giờ vào hoặc ra: tính 0 công cho đến khi đề xuất chấm công được duyệt.
5. Người duyệt làm thêm giờ: đang là quản lý trực tiếp; Quy chế chi tiêu nội bộ ghi Trưởng phòng → HCTH → Giám đốc. Giới hạn làm thêm (40 giờ/tháng, 12 giờ/ngày) đang chỉ cảnh báo, không chặn.
6. Nghỉ phép thứ Bảy/Chủ nhật của bảo vệ: phân hệ Nghỉ phép chỉ tính ngày làm việc — tạm dùng ô "Nghỉ" trên lịch phân ca.
7. Vi phạm đã ghi sổ KPI không tự xóa khi đề xuất chấm công được duyệt sau đó — HCTH xóa tay.
8. Máy chủ đặt sau proxy/NAT phải bật `TRUST_PROXY` để kiểm tra IP mạng cơ quan đúng. Nhận diện khuôn mặt: tạm nhập dữ liệu thiết bị qua CSV.

### F2. Tin nhắn nội bộ
1. Thu hồi tin nhắn hiện xóa hẳn nội dung và tệp đính kèm (trong 24 giờ, cấu hình `chat.edit_window_hours`). Với hồ sơ cơ quan có cần giữ bản lưu không?
2. Các kênh "4.", "7.", "Duyệt – Công văn ký số 2026" và bot "Trợ lý GĐ" chưa tạo sẵn (chưa có danh sách thành viên) — tạo trên giao diện.

### F3. Ký điện tử nội bộ
1. Đây là chữ ký điện tử nội bộ (ảnh chữ ký + mật khẩu + mã băm + dấu thời gian máy chủ), **không phải chữ ký số CA**, không có giá trị pháp lý với văn bản phát hành ra ngoài.
2. Mỗi lần ký nội bộ ghi lại toàn bộ tệp PDF nên làm mất hiệu lực chữ ký số MISA eSign đã có trong tệp → **ký nội bộ trước, ký số CA sau cùng**.
3. Cần đặt `esign.base_url` theo địa chỉ mạng nội bộ để mã QR xác minh trỏ đúng.

### F4. Tài sản công (Phòng HCTH và Phòng KH-TC)
1. Hao mòn năm đầu theo TT 23/2023/TT-BTC: đang tính đủ cả năm; có sẵn lựa chọn tính theo số tháng hoặc bắt đầu từ năm sau — cần đối chiếu thông tư.
2. Thời gian sử dụng, tỷ lệ hao mòn khởi tạo của 9 loại là giá trị tham khảo (Nhà 25 năm/4%, Phương tiện 10/10%, Máy văn phòng – CNTT 5/20%, Máy khác và Nội thất 8/12,5%, Phần mềm 5/20%, CCDC không tính) — rà theo phụ lục TT 23/2023.
3. Ngưỡng tài sản cố định: đang cảnh báo khi dưới 10.000.000 đ.
4. Thành phần ký biên bản thanh lý (Người lập / Phòng KH-TC / Thủ trưởng) — có cần thêm Hội đồng thanh lý?
5. Phòng KH-TC cần xem toàn bộ sổ tài sản: tạo vai trò riêng có quyền `assets.view_all` (không gán qua vai trò "manager" vì bị giới hạn theo phòng).
6. Trước khi in tem hàng loạt phải đặt địa chỉ mạng nội bộ cố định cho mã QR (`qr_base_url`).
7. Quản trị gán vai trò "Quản lý tài sản công" cho người phụ trách (hệ thống không tự gán); bổ sung danh mục địa điểm thực tế.
8. Mục "Không có" khi kiểm kê không tự ghi giảm — phải xác minh rồi lập báo mất.

### F6. Ủy quyền, Nghỉ phép
1. Hạn dùng phép tồn năm trước (`carry_expiry`, dạng DD/MM) đang để trống = không giới hạn, để giữ nguyên số liệu hiện có. Phòng HCTH đặt theo quy chế (ví dụ 31/03); khi đặt, phép tồn được trừ trước phép năm.
2. Ủy quyền chỉ áp dụng cho việc đang chờ người ủy quyền trong khung thời gian, không tự giao lại việc cũ, không chuyển tiếp (A→B, B→C thì C không làm thay A). Người nhận ủy quyền không tự duyệt đề xuất/đơn của chính mình.

### F7. Văn bản nội bộ, kho lưu trữ, Bảng tin
1. Quyền phát hành văn bản nội bộ (`docs.internal.issue`) và quản lý kho lưu trữ (`docs.archive.manage`) chỉ cấp sẵn cho vai trò Văn thư — cần gán thêm cho nhân viên lưu trữ (thuynt, oanhnth) nếu phù hợp.
2. Có sẵn 5 sổ văn bản nội bộ; rà soát ký hiệu, cách đánh số theo quy chế công tác văn thư của Ban.
3. Bình chọn chỉ thông báo cho toàn cơ quan khi người tạo có quyền đăng thông báo (tránh làm phiền).

### F5. Lương – Thu nhập
1. Mẫu bảng lương minh họa dùng lương cơ sở 2.340.000 đ và tỷ lệ BHXH/BHYT/BHTN mẫu — Phòng HCTH, KH-TC kiểm tra mức hiện hành và dựng mẫu bảng lương thật.
2. Công thức chưa có điều kiện (IF) nên thuế TNCN lũy tiến tính ngoài rồi dán vào; ứng lương chưa tự trừ vào kỳ lương (nhập vào cột Tạm ứng).
3. Quản trị hệ thống không tự động xem được số liệu lương: phải gán quyền `payroll.*` cho đúng người (mặc định: Giám đốc duyệt và xem; vai trò HCTH lập bảng).
