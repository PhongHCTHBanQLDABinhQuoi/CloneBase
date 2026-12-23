# CloneBase — WAVE 8.3 hoàn tất (23/12/2026): 8 phân hệ port Rust qua GATE rust-anything

**Bối cảnh.** CloneBase viết lại toàn bộ Base.vn (29 phân hệ) sang Rust/Axum kiểu strangler-fig,
dùng chung SQLite với bản Node trong giai đoạn chuyển tiếp. WAVE 8.3 là đợt đưa 8 phân hệ còn lại
đạt parity (khớp hành vi Node) và bật native trên gateway Rust.

## Kết quả: 8/8 phân hệ đạt GATE và đã hợp nhất vào `main`

Mỗi phân hệ được kiểm bằng **rust-anything** (ghi lại hành vi bản Node gốc → phát lại trên bản Rust
với DB seed → so khớp status/header/body), gọi là **GATE**. Số "N/N" là số ca kiểm khớp tuyệt đối.

| Phân hệ | GATE | Nội dung chính đã đạt parity |
|---|---|---|
| meetings (họp) | 29/29 | lịch họp lặp (series), biên bản, thống kê, phòng họp |
| tables (bảng dữ liệu) | 58/58 | xem kanban/lịch/gallery, trường công thức, trường liên kết, lọc/sắp xếp lưu, phân quyền theo view |
| esign (ký điện tử) | 42/42 | ký nhiều bên tuần tự/song song, SLA, nhắc/từ chối, bằng chứng & nhật ký ký, báo cáo |
| goals (mục tiêu/OKR) | 47/47 | check-in định kỳ, bảng điểm, cây mục tiêu cha–con, tiến độ theo key-result, xuất/nhập |
| booking (đặt phòng/tài nguyên) | 89/89 | quy tắc tài nguyên, duyệt, đặt lặp, đặt hàng loạt, kiểm trùng lịch, báo cáo |
| requests (đề xuất) | 33/33 | SLA theo giờ, ủy quyền người duyệt, nhãn, mẫu in Word, bộ đếm phiếu, liên kết liên phân hệ |
| chat (nhắn tin) | 85/85 | luồng/@nhắc, chuyển tin thành việc/đề xuất, tệp/chuyển tiếp, cảm xúc, tìm, ghim, bình chọn |
| docs (văn thư/công văn) | 59/59 | sổ công văn đến/đi/nội bộ (ND30), trình ký, phát hành, kho lưu, xuất CSV, tính ngày làm việc theo lịch nghỉ |

Sau khi gộp đủ 8 phân hệ, gateway Rust (cổng 8080) được **build lại sạch** và chạy bản mới;
các tuyến native mới đều do Rust xử lý (không còn rơi proxy sang Node). Kiểm quyền 2 lớp
(per-request + per-object) được giữ nguyên ở mọi phân hệ.

## Cách tổ chức thi công (bài học vận hành)

- **Nhiều AI song song dưới một điều phối viên:** một phiên "Nền" điều phối + nhiều "subagent",
  mỗi subagent nhận một phân hệ, tự build – chạy GATE – sửa diff – commit, rồi báo kết quả về Nền.
  Nền kiểm lại GATE độc lập + soi phạm vi thay đổi trước khi hợp nhất.
- **Khóa build toàn máy (semaphore, tối đa 2 build cùng lúc):** cho phép mở nhiều worker mà không
  cạn RAM trên máy 15.5GB — các build xếp hàng, chỉ 2 chạy thật.
- Nguyên tắc: **một AI cho một nhánh/thư mục làm việc** (hai AI cùng một chỗ sẽ đụng git/build).

## Các bẫy kỹ thuật đã phát hiện & cách xử lý

1. **Chạy rust-anything phải bằng PowerShell, không dùng Git-bash** (Git-bash làm hỏng đường dẫn
   tham số → lỗi "os error 183").
2. **Mã hoá tiếng Việt (mojibake):** tập request đầu vào phải thoát ký tự dạng `\\uXXXX` (giữ ASCII);
   cần sửa harness đọc đầu vào theo UTF-8.
3. **Seed DB hỏng khi máy quá tải** (đua ghi WAL, tiến trình seed bị ngắt giữa chừng) → hàng loạt lỗi
   401 / thiếu cột; khắc phục: tạo lại seed, không phải lỗi mã nguồn.
4. **Lệch "phút đồng hồ"** trong chuỗi xem trước có nhúng giờ thực → chạy lại GATE là khớp.
5. **Bẫy hợp nhất:** nhánh cũ mang theo bản cũ của tệp dùng chung → không hợp nhất "mù"; giữ bản
   mới nhất ở nhánh chính, chỉ áp lại đúng thay đổi nhỏ thật sự của phân hệ.

## Nợ kỹ thuật còn lại (ghi nhận, làm sau)

- esign & docs cần thư viện PDF để đóng dấu chữ ký / bản dấu chìm văn bản mật (các tuyến này tạm giữ ở Node).
- esign: bàn giao lượt ký khi người ký nghỉ (do quản trị phân hệ điều phối).
- Sửa harness đọc tập đầu vào theo UTF-8 để giữ được nhãn tiếng Việt trong ca kiểm.

*(Tài liệu non-PII: chỉ mô tả nghiệp vụ & kiến trúc, không chứa dữ liệu người dân, token hay mật khẩu.)*
