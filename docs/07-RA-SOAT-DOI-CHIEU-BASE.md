# RÀ SOÁT ĐỐI CHIẾU VỚI BASE — ĐỢT BỔ SUNG 07/12/2026

Đối chiếu 25 ứng dụng Base đơn vị đang đăng ký (xem `06-KHAO-SAT-THUC-TE-BASE.md`) và 267 dòng của `01-BANG-KIEM-KE-CHUC-NANG.csv` với hệ thống mới.

## 1. Bảng đối chiếu theo ứng dụng Base

| Ứng dụng Base | Phân hệ hệ thống mới | Tình trạng |
|---|---|---|
| Account | Quản trị hệ thống | **Đã xong** bổ sung: xác thực 2 lớp (TOTP, mã dự phòng, bắt buộc theo vai trò), lịch sử đăng nhập, quản lý phiên, quên mật khẩu qua email, thông báo email có hàng đợi, ảnh đại diện, ẩn số điện thoại/email, đổi biểu trưng, thao tác hàng loạt |
| Account (ủy quyền tạm thời) | Ủy quyền (mới) | **Đã xong**: ủy quyền duyệt khi vắng cho Đề xuất, Nghỉ phép, Quy trình; lịch sử ghi "thay mặt" |
| Message / XSpace | Tin nhắn (mới) | **Đã xong**: kênh, nhóm, 1-1, nhắc @, trả lời, cảm xúc, ghim, đính kèm, thời gian thực |
| Wework | Công việc | **Đã xong** bổ sung: Gantt (tuần/tháng/quý), lịch tháng, mốc dự án, nhân bản công việc |
| Wework (mục tiêu) / Goal | Mục tiêu (mới) | **Đã xong**: mục tiêu Ban – phòng – cá nhân, kết quả then chốt (tự tính theo công việc liên kết), check-in, nhắc check-in |
| Wework (báo cáo lãnh đạo) | Bảng điều hành (mới) | **Đã xong**: biểu đồ tổng hợp toàn Ban, trưởng phòng chỉ xem phòng mình |
| Workflow | Quy trình | Có. **Đã xong** bổ sung: thống kê theo người xử lý, nhãn, lưu trữ phiếu, mẫu in |
| Request | Đề xuất | Có. **Đã xong** bổ sung: giới hạn người dùng loại đề xuất, duyệt hàng loạt, tạo việc từ đề xuất, vô hiệu hóa, tỷ lệ duyệt đúng hạn, thay người duyệt hàng loạt |
| Sign | Ký điện tử (mới) | **Đã xong**: ký nháy, ký, xác nhận; tuần tự/song song; mã QR xác minh (chữ ký nội bộ, không phải chữ ký số CA) |
| Office | Văn bản | Có. **Đã xong** bổ sung: văn bản nội bộ, kho lưu trữ hồ sơ (NĐ 30/2020), mượn – trả hồ sơ, lịch sử sửa sau ban hành |
| Drive Pro / Drive | Tài liệu | Có |
| Timeoff | Nghỉ phép – Công tác | Có. **Đã xong** bổ sung: tạo hộ đơn, nhập quỹ phép từ Excel, hạn dùng phép tồn, mẫu in đơn |
| Checkin + Schedule | Chấm công – Phân ca (mới) | **Đã xong**: chấm công web theo IP, nhập máy chấm công, phân ca bảo vệ, đổi ca, làm thêm giờ, bảng công tháng, nối sổ vi phạm KPI |
| Payroll | Lương – Thu nhập (mới) | **Đã xong**: mẫu bảng lương có công thức (không dùng eval), kỳ lương, dán từ Excel, duyệt – gửi phiếu, phiếu lương cá nhân, thắc mắc, ứng lương; quản trị hệ thống không xem được số liệu |
| Me | Cổng nhân viên (mới) | **Đã xong**: trang tổng hợp cá nhân (hợp đồng, phép, công, tài sản, liên kết phiếu lương, KPI, mục tiêu, việc cần làm) |
| Onboard | Hội nhập – Nghỉ việc (mới) | **Đã xong**: 2 mẫu (hội nhập, nghỉ việc), tự giao việc theo ngày làm việc, đồng bộ khi việc hoàn thành |
| HRM | Hồ sơ nhân sự | Có |
| Meeting | Lịch họp | Có (gồm họp lặp lại) |
| Booking | Đặt lịch tài nguyên (mới) | **Đã xong**: xe công, thiết bị, phòng họp (chặn trùng hai chiều với Lịch họp), duyệt, nhật ký xe, báo cáo tháng |
| Asset | Tài sản công (mới) | **Đã xong**: sổ TSCĐ – CCDC, hao mòn, cấp phát – thu hồi – điều chuyển – sửa chữa – thanh lý, kiểm kê quét mã QR, in tem, nhập CSV, báo cáo |
| Inside | Bảng tin | Có. **Đã xong** bổ sung: bình chọn, sự kiện, sinh nhật, thành viên mới, lượt xem, kênh riêng |
| Square | Bảng tin (Diễn đàn, Sáng kiến) | Có (đơn vị chưa dùng trên Base) |
| Table | — | Không làm: đơn vị chưa tạo bảng nào |
| Process | — | Chưa khảo sát được (tài khoản không có quyền) |
| VSS, PIT, eBHXH | — | Không làm: là cổng kết nối dịch vụ công bên ngoài (BHXH, thuế TNCN); tiếp tục dùng phần mềm chuyên dụng |
| Ứng dụng di động | Cài như ứng dụng (PWA) | **Đã xong**: cài lên màn hình điện thoại từ trình duyệt (cần HTTPS) |

## 2. Kiểm thử tích hợp (07/12/2026)

- Mỗi nhóm tự kiểm thử API trên máy chủ thử riêng: Tin nhắn 123/123, Ký điện tử 153/153, Chấm công 81/81, Tài sản 118/118, Lương 132/132, Cổng nhân viên – Hội nhập – Đặt lịch 139/139, Bảo mật tài khoản 131/131, Mục tiêu – Gantt – Bảng điều hành 118/118, Ủy quyền – Đề xuất – Nghỉ phép – Quy trình 146/146, Bảng tin 90/90, Văn bản 98/98 (sau khi sửa 3 lỗi).
- Kiểm thử nhanh toàn hệ thống (`scripts/smoke-test.js`): 35/35 đạt với đủ 22 module.
- Trên bản sao dữ liệu dùng thử: 22/22 module nạp được, mọi migration chạy sạch; trình duyệt mở 31 trang (mọi mục menu và các trang mới) không có lỗi JavaScript.
- Bản dùng thử đã nâng cấp; bản sao lưu trước nâng cấp: `data-demo/backups/truoc-nang-cap-dot2-*.db`.
- Menu trái chia nhóm: Công việc, Hành chính – Văn thư, Nhân sự, Tài sản – Hậu cần, Quản trị.

## 3. Giao diện

- Bộ kỹ năng thiết kế dùng: `ui-ux-pro-max` (hồ sơ Government/Public Service) và `hallmark` (rà "mùi AI").
- Màu chủ đạo **xanh dương – trắng** có dải chuyển màu (thanh trên cùng, mục menu đang chọn, nút chính, tấm đăng nhập đổi sắc chậm); đỏ – vàng chỉ còn trong logo Ban.
- Phông Lexend (tiêu đề, con số) + Source Sans 3 (nội dung), tự lưu trữ, hỗ trợ đủ tiếng Việt.

## 4. Còn để giai đoạn sau

- Đăng nhập một lần (SSO), API/webhook cho hệ thống ngoài, thông báo qua Zalo.
- Tích hợp trực tiếp máy chấm công nhận diện khuôn mặt (hiện nhập CSV).
- Ký số CA (MISA eSign, VNPT…) qua API của nhà cung cấp.
- Soạn thảo tài liệu trực tuyến.
