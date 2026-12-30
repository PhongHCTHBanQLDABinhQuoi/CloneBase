# Đếm màn hình cấu hình: Base vs Lark vs CloneBase

> Lập ngày **30/12/2026** (Đợt dài 3 — Việc 4).  
> **Phép đo khác hẳn đếm endpoint:** endpoint đo **API bán ra ngoài**, còn tài liệu này đo **những
> màn hình/mục cấu hình mà người quản trị tự làm được trên giao diện**.  
> **Nguyên tắc trung thực:** không đăng nhập Base hay Lark; chỉ đếm từ tài liệu trợ giúp công khai
> (`help.base.vn`, `larksuite.com/hc`) và tài liệu kiểm chứng trong `platform-rust/docs/giao-dien/`.
> **Chỗ nào tài liệu công khai không cho phép đếm chính xác tổng số màn thì ghi rõ *"chưa đo được"*
> kèm con số tối thiểu đã kiểm chứng (`≥ N`).** Không đụng 5 phân hệ vùng cấm.

---

## 1. Bảng so sánh 3 cột (ngoài vùng cấm)

| Phân hệ / mảng | **Base.vn** *(tài liệu `help.base.vn` + `DOI-CHIEU-*.md`)* | **Lark** *(tài liệu `larksuite.com/hc`)* | **CloneBase** *(đếm từ `platform-rust/docs/giao-dien/*.md`)* |
|---|---|---|---|
| **Quản trị chung (Admin Console)** | Chưa đo được tổng số màn *(có `Base Account` cài đặt chung & thông báo email ngày)* | **≥ 18 mục con** trên 4 trụ Admin Console: `Organization` (6: Members, Departments, Units/Groups, Field Settings, External/Trusted Parties, Directory Sync) · `Workplace` (3: Customization, Builder, App Management) · `Security & Compliance` (5) · `Settings` (4) | **15 thẻ `/admin`** (`admin.md`:19 — gồm 10 thẻ cấu hình/quản trị lõi: Phòng ban & chức danh, Vai trò & phân quyền, Cấu hình hệ thống, Email SMTP, Ngày nghỉ lễ, Nhóm người dùng, Sao lưu, Mã API, Webhook, Bàn giao; **0** màn đa cơ quan) |
| **Bảng dữ liệu (`tables` / Table / Base)** | Chưa đo được *(API công khai 3 endpoint, không lộ màn cấu hình)* | Chưa đo được *(hậu đài Base editor không mở công khai; SDK `bitable`+`base` mở **24/52** thao tác dựng khuôn)* | **3 tab cấu hình / bảng** (`Cột`, `Phân quyền`, `Biểu mẫu công khai`) + **1 hộp cài đặt toàn hệ thống** (`PUT /api/tables/settings`) — *chưa có UI `row-rules`/`options.acl`* (`tables.md`:19,37) |
| **Đề xuất (`requests` / Request / Approval)** | Chưa đo được *(tài liệu lộ tùy chỉnh email theo từng nhóm đề xuất, trường tùy chỉnh, người duyệt)* | **≥ 2 tầng:** gán quyền trong Admin Console + **Approval Admin Console** riêng (tạo/sửa quy trình, form widget, nhánh, tự bỏ qua, quản trị phụ) | **1 cụm màn** (`/requests/types`, `/requests/types/:id` — `requests.md`) |
| **Quy trình (`workflow` / Workflow)** | **8 nhóm tùy chọn** *(~18 công tắc trong nhóm *Tùy chỉnh quy trình* + cấu hình cấp giai đoạn & trường tùy chỉnh — [LOP-CAU-HINH-BASE.md](LOP-CAU-HINH-BASE.md))* | *(gộp chung trong Approval Admin Console)* | **1 cụm màn** (*Quản lý và thiết kế quy trình* — `workflow.md`) |
| **Công việc (`tasks` / Wework / Tasks)** | **≥ 4 mục thiết lập** đã thấy trên `help.base.vn` *(phân quyền thao tác, quyền xóa dự án/phòng ban, quyền sửa việc với người nhận, milestone; + nhân bản dự án giữ 10 nhóm tùy chọn — `DOI-CHIEU-WEWORK.md`)* | Chưa đo được *(API `task/v2/custom_fields` mở 8 endpoint)* | Chưa tách tab cấu hình toàn phân hệ *(thiết lập gắn theo từng dự án/mẫu)* |
| **Mục tiêu (`goals` / Goal / OKR)** | **≥ 4 mục thiết lập** trên `help.base.vn` *(Team, Nhóm Metric, Metric, Công thức Metric)* | Chưa đo được *(API OKR không tạo trường/công thức)* | Chưa tách màn cấu hình thư viện `metric` / trường theo chu kỳ |
| **Đặt tài nguyên (`booking` / Booking)** | **≥ 3 mục** trên `help.base.vn` *(nhóm tài nguyên, tài nguyên, phân quyền quản lý & định kỳ/giới hạn; + thực thể `purpose`)* | Chưa đo được *(phòng họp trong `Meeting Room`)* | **1 tab** (*Tài nguyên dùng chung* — `booking.md`) |
| **Cuộc họp (`meetings` / Meeting / Calendar)** | **≥ 3 mục** trên `help.base.vn` *(nhóm cuộc họp & mục đích, liên kết Booking, email thông báo cuộc họp)* | Chưa đo được *(VC có `reserve_configs/:id/form` qua API)* | **2 tab** (*Phòng họp*, *Mẫu văn bản* — `meetings.md`) |
| **Tài sản (`assets` / Asset)** | **≥ 5 mục cài đặt** trên `help.base.vn` *(địa điểm, loại tài sản, nhà cung cấp, nhãn/tags, trạng thái; + `custom.actions`, `request.purposes` lộ ở API)* | *(không có đối ứng)* | Chưa tách màn cấu hình trạng thái/hành động/nhà cung cấp/tags riêng |
| **Kho tài liệu (`drive` / Drive / Docs)** | Chưa đo được *(0 Postman collection; 6 bài hướng dẫn — `DOI-CHIEU-DRIVE-ONBOARD.md`)* | **≥ 1 cụm màn** (*Admin Console → Security & Compliance → Member Permissions → Docs settings*: chia sẻ ngoài, tạo wiki space) | **1 mục hạn mức** (*Dung lượng & hạn mức* — `drive.md`); chưa tách màn chính sách chia sẻ ngoài |
| **Văn bản & Ký số (`docs` / Office / Sign)** | **≥ 1 bảng** phân quyền thao tác Office trên `help.base.vn` *(+ kho lưu/sổ văn bản)*; Sign: chưa đo được | *(xem Docs settings ở trên; `docs` khác nghĩa hành chính)* | Các cài đặt sổ/mẫu nằm lẫn trong nghiệp vụ `docs`/`esign`, chưa có trang `docs-esign` cấu hình khuôn chung |
| **Bảng tin & Tri thức (`news` / Inside / Knowledge)** | **≥ 2 mục** *(thông tin công ty, thêm/quản trị kênh nội bộ)*; Knowledge: chưa đo được | *(xem mục Wiki space ở Docs settings)* | Chưa tách trang cấu hình cổng duyệt `news_kb` / đóng mở kênh |
| **Trao đổi (`chat` / Message / Messenger)** | Chưa đo được *(0 Postman collection)* | Chưa đo được *(API `im` có cấu hình `chat_tabs`/`menu_tree`)* | Chưa có trang cấu hình khuôn `chat` tách riêng |
| **Ủy quyền · Bảng điều khiển · Tự động hóa · Cổng (`delegation`/`dashboard`/`automation`/`portal`)** | `Process` (tự động hóa): có màn thiết lập quy trình liên ứng dụng (chi tiết số màn: chưa đo được). Còn lại: chưa đo được | `Workplace`: **3 mục** (Customization, Builder, App Management) | `automation`: cấu hình luật/webhook (không có trang hạn mức riêng); `delegation`/`dashboard`/`portal`: chưa có trang cấu hình khuôn cấp cơ quan |

---

## 2. Chỗ lệch đáng kể nhất (vì sao phép đo này quý)

1. **Nghịch lý Base.vn — "API đóng nhưng hậu đài mở":**  
   Ở [DOI-CHIEU-BASE-API.md](DOI-CHIEU-BASE-API.md), Base có **0/176 endpoint** dựng khuôn qua API.
   Nhưng ở bảng trên, riêng tài liệu công khai `help.base.vn` đã lộ hàng loạt màn cài đặt quản trị
   (Workflow **8 nhóm tùy chọn / ~18 công tắc**, Asset **≥ 5 danh mục/trạng thái**, Goal **4 lớp
   metric**, Booking/Meeting nhóm & mục đích mở). **Đừng bao giờ đánh giá Base yếu chỉ vì API mỏng.**
2. **Nghịch lý CloneBase — "Mạnh `/admin`, mỏng cấu hình khuôn từng phân hệ":**  
   CloneBase có **15 thẻ quản trị ở `/admin`** (118/118 chức năng `/ui` theo `admin.md`), cộng bộ dựng
   mạnh ở `tables` (3 tab + settings), `requests` và `workflow`. Ngược lại, **đa số phân hệ còn lại
   (`assets`, `goals`, `tasks`, `drive`, `news`, `chat`, `delegation`, `dashboard`, `automation`,
   `portal`) chưa có màn hình cấu hình khuôn cấp cơ quan** — đó chính là lý do 14 mockup
   `mockups/cau-hinh-khuon-*.html` được dựng trong Đợt 1–3.
3. **Điểm chung cần học từ Lark Admin Console:**  
   Lark gom **bật/tắt app, tùy biến cổng, trường tùy chỉnh, quyền thành viên, bảo mật** vào một
   **Admin Console thống nhất** (4 trụ, ≥ 18 mục con) thay vì để mỗi phân hệ tự bày cài đặt một nơi.
   Đây là hình mẫu trực tiếp cho **mặt phẳng điều khiển + cấu hình khuôn cấp cơ quan (T1–T2)**.

---

## 3. Giới hạn của phép đo

- **Không đăng nhập** hệ thống quản trị Base hay Lark → mọi con số phía Base/Lark là **số tối thiểu
  (`≥ N`)** xác minh được từ tài liệu công khai (`help.base.vn`, `larksuite.com/hc`) và các tệp
  `DOI-CHIEU-*.md`, **KHÔNG** phải tổng số màn thật trong hậu đài. Chỗ không kiểm được ghi thẳng
  *"chưa đo được"*.
- Với **CloneBase**, số liệu lấy từ tiêu đề/tab trong các tệp `platform-rust/docs/giao-dien/*.md`
  (mốc 25–26/12/2026); không mở `web/src/` hay `crates/`. *(Lưu ý `tasks.md`, `goals.md`, `assets.md`,
  `news.md`, `chat.md`, `delegation.md`, `dashboard.md`, `docs.md`, `esign.md` không chia tiêu đề
  `###` theo tab cấu hình nên cần đọc mã giao diện ở phiên khác nếu muốn đếm hộp thoại phụ chi tiết.)*
