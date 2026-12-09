# ĐỐI CHIẾU CHỨC NĂNG CHI TIẾT VỚI BASE — ĐỢT 3 (08/12/2026)

## 1. Cách làm
- **Nguồn về Base:** trung tâm hướng dẫn công khai của Base (help.base.vn, khoảng 600 bài hướng dẫn và ghi chú phát hành đến 10/2026) và trang giới thiệu sản phẩm base.vn. Chỉ ghi lại tên chức năng, diễn đạt lại; không sao chép nội dung, giao diện, mã nguồn của Base.
- **Nguồn về hệ thống mới:** kiểm kê trực tiếp từ mã nguồn (route máy chủ, giao diện) của 22 phân hệ, không dựa vào tài liệu.
- **Kết hợp** với khảo sát thực tế tài khoản Base của đơn vị (`06-KHAO-SAT-THUC-TE-BASE.md`) để ưu tiên chức năng đơn vị đang dùng.
- Đợt 1–2 đối chiếu theo **ứng dụng** (`07-RA-SOAT-DOI-CHIEU-BASE.md`). Đợt 3 đối chiếu theo **từng chức năng** trong mỗi ứng dụng.

## 2. Những điều phát hiện quan trọng
1. **Base đã đổi cấu trúc sản phẩm 2025–2026** (Timesheets gộp Checkin, Schedule, Timeoff, Overtime; Inside thành Townhall; Table thành Datasets; Workflow, Service thành BPM). Trung tâm hướng dẫn vẫn dùng tên cũ. Hệ thống mới đối chiếu theo chức năng, không theo tên gói.
2. **Base Process ("Trung tâm liên kết")** là công cụ nối tự động giữa các ứng dụng (khi có sự kiện ở ứng dụng này thì làm việc ở ứng dụng kia), không phải quản lý quy trình nghiệp vụ. Hệ thống mới làm tương đương: phân hệ **Liên kết tự động** và **Webhook**.
3. **Điểm hệ thống mới đã vượt Base** (đúng nghiệp vụ khu vực công): văn thư theo NĐ 30/2020 (độ khẩn/mật theo cấp, hạn xử lý văn bản đến, bút phê, lập hồ sơ, nộp lưu, mượn trả hồ sơ, sổ đăng ký); chấm điểm KPI theo quy chế của Ban; nhật ký hoạt động toàn hệ thống; lịch sử đăng nhập, quản lý phiên; dữ liệu lưu tại máy chủ của Ban.
4. **Điểm Base không có mà đơn vị cần**: quản lý dự án đầu tư (vốn, gói thầu, hợp đồng, bảo lãnh, giải ngân), hồ sơ bồi thường hộ dân, tiếp công dân và đơn thư. Đợt 3 xây ba phân hệ này.
5. **Không làm được bằng phần mềm nội bộ** (cần hợp đồng hoặc kết nối của nhà cung cấp, cơ quan khác): ký số CA (VNPT SmartCA, Viettel MySign…), liên thông văn bản quốc gia, nộp BHXH qua I-VAN, nộp tờ khai thuế XML qua HTKK/eTax, đồng bộ trực tiếp máy chấm công khuôn mặt, đăng nhập một lần (SSO) với Google/Microsoft, Zalo OA. Hệ thống mới chuẩn bị chỗ cắm hoặc xuất tệp để làm thủ công.
6. **Không phù hợp khu vực công, không làm:** Base Finance/Accounting (kế toán doanh nghiệp TT 200 — Ban dùng phần mềm kế toán hành chính sự nghiệp), CRM, Income/Invoice, ESOP, Reward đổi quà, Run, Referral có thưởng, các tính năng AI tạo sinh.

## 3. Danh sách bổ sung đợt 3 (13 nhóm xây song song)
| Nhóm | Phân hệ | Chức năng bổ sung chính |
|---|---|---|
| 1 | Công việc | Trường tùy chỉnh theo dự án; công việc phụ thuộc FS/SS/FF/SF; thẻ dự án Thảo luận, Tài liệu, Hoạt động, Báo cáo tiến độ (SPI); bộ lọc đã lưu; mẫu dự án, nhân bản dự án; nhập Excel; thao tác hàng loạt; nhãn, ma trận Eisenhower; "Nhân viên của tôi"; khóa kết quả, lý do sửa ngày hoàn thành, thời lượng định mức |
| 2 | Nghỉ phép, Chấm công | Nghỉ theo giờ; cộng phép hằng tháng; thứ tự trừ phép; quỹ nghỉ bù từ làm thêm; nhật ký biến động phép; khóa đơn sau chốt công; mẫu đơn Word; chấm công theo vị trí; ca mở; hệ số làm thêm; nhân viên xác nhận bảng công; duyệt bảng công nhiều cấp |
| 3 | Lương | Hàm IF/MIN/MAX/ROUND, thuế TNCN lũy tiến; biến tự lấy từ hồ sơ, chấm công, ứng lương; mẫu bảng lương viên chức; xác nhận phiếu lương; số tiền bằng chữ; tệp chuyển khoản; kỳ tổng hợp; quyết toán thuế năm |
| 4 | Hồ sơ nhân sự, Hội nhập | Vị trí việc làm, định biên; trường tùy chỉnh; giấy tờ có hạn và nhắc; người phụ thuộc; đề xuất cập nhật có duyệt; kiểm trùng CCCD; quyết định nhân sự tự hiệu lực; sinh hợp đồng, quyết định từ mẫu Word; tạm nghỉ; báo cáo biến động |
| 5 | Tuyển dụng, Đào tạo (mới) | Kế hoạch, đợt tuyển dụng viên chức, hội đồng, các vòng, phiếu chấm, xếp hạng, chuyển thành hồ sơ; khóa học nội bộ, bài kiểm tra, chứng nhận, xác nhận đọc quy chế |
| 6 | Đánh giá, Mục tiêu, Họp, Đặt lịch | So sánh KPI giữa các kỳ, xếp loại năm, ma trận 9 ô; quyền riêng tư và bảng điểm mục tiêu; chương trình họp, ghi chú cá nhân, biểu quyết, kết luận, thống kê họp; đặt lặp lại, giới hạn lượt |
| 7 | Bảng tin, Tài liệu, Tin nhắn | Duyệt bài; trang Đơn vị; kho tri thức, thư viện; hỏi đáp có bình chọn, theo dõi, xếp hạng; hạn mức dung lượng; soạn thảo trực tuyến; webhook vào kênh; tạo việc từ tin nhắn; trợ lý tóm tắt buổi sáng |
| 8 | Đề xuất, Quy trình | Trường bảng, công thức, tiền bằng chữ, trường của người duyệt; điều kiện AND/OR; mẫu in Word; trình ký ngay trong đề xuất, phiếu; bảo mật trường; giao người theo điều kiện; tự nhảy bước; kéo ngược; báo cáo phễu, thời gian từng bước |
| 9 | Văn bản, Ký điện tử | Chỉ xem, dấu chìm văn bản mật; văn bản thay thế, hết hiệu lực; duyệt cấp số; gửi văn bản đi qua email; mẫu in Word; nhập hàng loạt; ký hàng loạt; mẫu hiển thị chữ ký; biên bản ký |
| 10 | Nền tảng, Quản trị | Xuất Excel thật toàn hệ thống; nhóm người dùng; tài khoản khách; mã truy cập API; webhook; bàn giao công việc khi nghỉ việc; báo cáo sử dụng; lịch hợp nhất và đăng ký lịch .ics; ngày lễ nửa ngày, ngày làm bù; bảng điều hành tùy chỉnh |
| 11 | Tiếp công dân, Đơn thư (mới) | Lịch, sổ tiếp công dân; tiếp nhận, phân loại, xử lý đơn; thời hạn theo Luật; giữ bí mật người tố cáo; văn bản mẫu; báo cáo định kỳ; tra cứu tình trạng đơn |
| 12 | Dự án đầu tư, Bồi thường GPMB (mới) | Danh mục dự án, hồ sơ pháp lý, gói thầu, nhà thầu, hợp đồng, bảo lãnh, kế hoạch vốn, giải ngân, báo cáo giám sát; hồ sơ hộ dân, tiến trình 21 bước, phương án, chi trả, tái định cư, bàn giao mặt bằng, báo cáo tiến độ GPMB |
| 13 | Bảng dữ liệu, Liên kết tự động (mới) | Bảng dữ liệu dùng chung (danh mục nhà thầu, gói thầu…), biểu mẫu công khai; luật "khi – nếu – thì" nối các phân hệ, nhật ký chạy |

Thư viện dùng chung viết trước khi giao việc: xuất Excel .xlsx thật (mọi nút xuất), điền mẫu Word .docx (biến, lặp dòng bảng), đọc/ghi tệp nén; cơ chế trang công khai có giới hạn tần suất.

## 4. Kết quả (08/12/2026)
- 13/13 nhóm hoàn thành đủ danh sách; hệ thống có **29 phân hệ** (thêm 7: Tuyển dụng, Đào tạo – Bồi dưỡng, Dự án đầu tư, Bồi thường – GPMB, Tiếp công dân – Đơn thư, Bảng dữ liệu, Liên kết tự động).
- Mỗi nhóm tự kiểm thử trên CSDL mới và bản sao dữ liệu dùng thử, gồm cả các trường hợp bị từ chối quyền và dữ liệu sai: API Nền tảng 158, Công việc 217, Đề xuất – Quy trình 150 (+30 trong tiến trình), Văn bản – Ký 256, Nghỉ phép – Chấm công 171, Lương 144 (+141 công thức), Hồ sơ 295, Tuyển dụng – Đào tạo 249, Đánh giá – Họp 262, Bảng tin – Tài liệu – Tin nhắn 222, Tiếp công dân 206, Dự án – GPMB 227, Bảng dữ liệu – Liên kết 247 — tất cả đạt, 0 lỗi; kiểm giao diện bằng Chrome không lỗi.
- Tích hợp: kiểm cú pháp toàn bộ mã; kiểm thử nhanh toàn hệ thống (`scripts/smoke-test.js`, chế độ nghiêm ngặt) **42/42**; trên bản sao dữ liệu dùng thử cả 29 phân hệ khởi động, mọi migration chạy sạch; mở **127 trang** bằng Chrome: 0 lỗi JavaScript, 0 lỗi máy chủ.
- Sửa khi ghép: tệp đã khóa trình ký không ai xóa được (kể cả quản trị); liên kết ngược từ công việc về tin nhắn, đơn thư; biến `DISABLE_JOBS` nhận "1".
- Bản dùng thử đã nâng cấp; sao lưu trước nâng cấp: `data-demo/backups/truoc-nang-cap-dot3-*.db`, mã nguồn trước nâng cấp: `data-demo/backups/ma-nguon-truoc-dot3-*.zip`.
- Điểm cần xác nhận: `05-VAN-DE-CAN-QUYET-DINH.md` mục G.
- Giới hạn còn lại: ký số CA, liên thông văn bản quốc gia, nộp BHXH/thuế điện tử, SSO, Zalo, đồng bộ máy chấm công khuôn mặt (cần nhà cung cấp); tệp chuyển khoản theo định dạng riêng từng ngân hàng; email chưa đính kèm tệp (gửi liên kết tải).
