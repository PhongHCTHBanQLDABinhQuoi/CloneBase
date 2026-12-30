# So giao diện với Base: 10 phân hệ tiếp theo

> Lập ngày **30/12/2026** (Đợt dài 5 — Việc 3). Tiếp theo [SO-GIAO-DIEN-5-PHAN-HE.md](SO-GIAO-DIEN-5-PHAN-HE.md).  
> **10 phân hệ ngoài vùng cấm:** `requests`, `meetings`, `tables`, `drive`, `news`, `docs`, `esign`,
> `chat`, `training`, `automation`.  
> **Nguyên tắc:** **không chấm phần trăm**; đối chiếu thẳng từng màn/khu vực Base công khai
> (`help.base.vn` và `DOI-CHIEU-*.md`, **không đăng nhập**) với màn hình CloneBase (`docs/giao-dien/*.md`).

---

## 1. `requests` ↔ Base Request (+ Base Service)

| Màn / khu vực của Base | CloneBase `requests` đang có | Khoảng cách |
|---|---|---|
| Danh sách & bộ lọc phiếu | `/requests` (9 tab phạm vi + số đếm) | Khớp sát |
| Trình dựng **Nhóm & Loại đề xuất** | `/requests/types` & `/requests/types/:id` (đủ cột bảng, người duyệt, điều kiện, mẫu in) | **Chưa** có đề xuất tự do `direct` (không cần tạo loại) |
| Chi tiết phiếu, bình luận 2 tầng | `/requests/:id` (bình luận 1 tầng qua `core_comments`) | Chưa có bài đăng cha 2 tầng; chưa có quyền ẩn từng trường theo nút duyệt |
| Thống kê SLA | `/requests/report` (3 bảng SLA) | Chưa có tự bỏ qua người duyệt quá hạn / leo cấp N tầng |

## 2. `meetings` ↔ Base Meeting

| Màn / khu vực của Base | CloneBase `meetings` đang có | Khoảng cách |
|---|---|---|
| Lịch họp & cuộc họp lặp lại | 6 tab: *Lịch công tác tuần · Cuộc họp của tôi · Cuộc họp lặp lại · Phòng họp · Thống kê họp · Mẫu văn bản* | Ta **mạnh hơn** về thể thức (giấy mời, biên bản, kết luận, trang in `/meetings/:id/print`) |
| **Nhóm cuộc họp & mục đích mở** (`group/list`) | 7 loại cuộc họp cố định | **Thiếu** màn tự tạo nhóm cuộc họp và mẫu in gắn theo nhóm |
| Khách mời & thư mời email | Quản lý khách trong ngăn chi tiết | Chưa có nhập khách Excel trực tiếp ở backend |

## 3. `tables` ↔ Base Table *(và đối chiếu thêm Lark `bitable`)*

| Màn / khu vực của Base / Lark | CloneBase `tables` đang có | Khoảng cách |
|---|---|---|
| Danh sách bảng & dữ liệu | 5 tab (`Dữ liệu · Thùng rác · Cột · Phân quyền · Biểu mẫu công khai`), 4 view (*Lưới, Kanban, Lịch, Thư viện*) | Base Table chỉ hở 3 endpoint đọc/ghi; **đối thủ thật là Lark `bitable`** |
| **UI quyền dòng & quyền cột** | Backend `row-rules` & `options.acl` đã xong (`test-row-col.js`) | **Thiếu màn cấu hình UI** trong tab *Phân quyền* / hộp thoại *Cột* |
| Liên kết 2 chiều, Gantt, nhóm trường | Chỉ liên kết 1 chiều, 4 view trên, cột phẳng | Xem thứ tự ưu tiên ở [TABLES-BAT-KIP-BITABLE.md](TABLES-BAT-KIP-BITABLE.md) |

## 4. `drive` ↔ Base Drive

| Màn / khu vực của Base | CloneBase `drive` đang có | Khoảng cách |
|---|---|---|
| Không gian tệp & thư mục | **7 không gian** (*Của tôi, Phòng, Chung, Được chia sẻ, Yêu thích, Gần đây, Thùng rác*) | Khớp đủ 6 bài Base Drive |
| Trình soạn thảo, phiên bản, hạn mức | `DriveDocEditor` (khóa mềm), `DriveTextEditor`, phiên bản tệp, quản trị hạn mức | Còn thiếu mạch nối **Drive → Ký điện tử** (`drive.md`:12) và chia sẻ đa chiều kiểu Lark |

## 5. `news` ↔ Base Inside + Knowledge + Square

| Màn / khu vực của Base | CloneBase `news` đang có | Khoảng cách |
|---|---|---|
| Bảng tin, thông báo, sự kiện, bình chọn, hỏi–đáp, sáng kiến | `/news` (6 thẻ kèm số chưa đọc), `/news/unit` | Khớp sát Base Inside; thiếu cờ **đóng/mở kênh** tách khỏi xóa mềm và tách quyền đăng khỏi quyền thành viên |
| **Kho tri thức & xác nhận đã đọc** | `/news/kb` (cây bài, phiên bản, **xác nhận đã đọc**, **cổng duyệt trước khi đăng `cb2f627`**) | Thư viện tài liệu mới ở mức tối thiểu (chưa lọc loại/định dạng, chưa xem PDF ngay) |
| Base Square (*Stack* tách riêng) | Hỏi–đáp + bình chọn đáp án + điểm thưởng | Chưa có khái niệm *Stack* tách riêng |

## 6. `docs` ↔ Base Office

| Màn / khu vực của Base Office | CloneBase `docs` đang có | Khoảng cách |
|---|---|---|
| Văn bản đến, đi, nội bộ, sổ & cấp số | 8 thẻ (*VB đến · VB đi · VB nội bộ · Kho lưu trữ · Sổ VB · Thống kê · Cấp số · Thiết lập*) | Đúng thể thức hành chính công VN |
| **Theo dõi vị trí lưu bản cứng** (`storage_id` / kho / sổ lưu) | Có *Kho lưu trữ* điện tử | **Thiếu** trường theo dõi vị trí lưu bản giấy theo *Văn phòng → Kho → Hộp/Sổ* |
| Danh sách nội bộ & thống kê | Bảng danh sách & số liệu | Chưa có cây thư mục bên trái cho VB nội bộ/lưu trữ, thống kê chưa vẽ biểu đồ (`docs.md`:12) |

## 7. `esign` ↔ Base Sign

| Màn / khu vực của Base Sign | CloneBase `esign` đang có | Khoảng cách |
|---|---|---|
| Trình ký, xem PDF, đặt ô ký, xác minh | 4 tab (*Hồ sơ ký · Chữ ký của tôi · Xác minh tài liệu · Báo cáo ký*), 9 hộp lọc, SHA-256, ký hàng loạt | Khớp sát luồng ký nội bộ |
| **Cấp số trong luồng ký & CA chuyên dùng** | Bước điền số vẫn qua Node proxy (`esign.md`:8) | Thiếu tích hợp **chữ ký số CA chuyên dùng + con dấu**; lưu ý pháp lý rõ ràng |

## 8. `chat` ↔ Base Message

| Màn / khu vực của Base Message | CloneBase `chat` đang có | Khoảng cách |
|---|---|---|
| Hội thoại 1-1, nhóm, chủ đề (thread), tìm kiếm, tin đã lưu | Đầy đủ + chat nổi (`FloatingChat.vue`), tạo việc/đề xuất từ tin nhắn, webhook, tự đồng bộ thành viên theo phòng/vai trò | Khớp sát |
| **Cuộc gọi video, `@all`, trạng thái đóng kênh** | Chưa có | Ba thiếu hụt đã ghi nhận từ `DOI-CHIEU-CHAT-KYSO.md` |

## 9. `training` ↔ Base Test

| Màn / khu vực của Base Test | CloneBase `training` đang có | Khoảng cách |
|---|---|---|
| Khóa học, chấm bài, kế hoạch năm, báo cáo | 6 tab (*Khóa của tôi · Chấm bài · Danh mục · Kế hoạch năm · Báo cáo · Cấu hình*) + chứng nhận PDF | Động cơ thi (`tr_quizzes`) gắn cứng vào khóa học; **chưa tách ngân hàng câu hỏi dùng chung** |

## 10. `automation` ↔ Base Process

| Màn / khu vực của Base Process | CloneBase `automation` đang có | Khoảng cách |
|---|---|---|
| Trình dựng luật, mẫu luật, nhật ký thực thi | 3 tab (*Luật · Nhật ký · Mẫu luật*), 6 loại hành động, webhook vào/ra có khóa ký | Đã có nền tốt; **thiếu màn tổng hợp theo LUỒNG** (*Luồng hỏng / Luồng hiệu lực*), thiếu phép `in-list`, thiếu hạn mức tần suất cho sự kiện nội bộ (`DOI-CHIEU-SERVICE-PROCESS.md` §5.2) |

---

## Tóm tắt điểm thiếu nổi bật nhất để chọn 5 mockup ở Việc 4

Từ tài liệu này và [SO-GIAO-DIEN-5-PHAN-HE.md](SO-GIAO-DIEN-5-PHAN-HE.md), 5 màn thiếu **đáng làm nhất**
*(không trùng với 3 mockup `tables` đã vẽ ở Đợt 2)* là:
1. **`assets` — Quản lý trạng thái, hành động tùy chỉnh & nhà cung cấp** (bỏ đóng cứng 6 biến động / 7 trạng thái).
2. **`goals` — Thư viện chỉ số `Metric` & công thức Metric** (nền đo lường OKR/KPI).
3. **`booking` — Thực thể Mục đích sử dụng (`purpose`) & ACL tài nguyên theo phòng**.
4. **`docs` — Theo dõi vị trí lưu bản cứng** (*Kho → Giá/Kệ → Hộp/Sổ lưu*).
5. **`automation` — Bảng theo dõi theo LUỒNG** (*Luồng hiệu lực / Luồng đang hỏng / Hạn mức tần suất*).
