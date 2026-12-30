# Sổ tay người dùng — 5 phân hệ dùng hằng ngày

> Cập nhật **30/12/2026**. Viết ngắn gọn cho cán bộ, chuyên viên dùng phần mềm mỗi ngày.  
> Gồm: **Văn bản**, **Đề xuất**, **Công việc**, **Cuộc họp**, **Bảng tin & Kho tri thức**.  
> *(Chỗ nào phần mềm chưa có sẽ ghi thẳng là chưa có.)*

---

## 1. Văn bản (`docs` — `/docs`)

- **Làm được gì:** quản lý 8 thẻ: *Văn bản đến · Văn bản đi · Văn bản nội bộ · Kho lưu trữ · Sổ văn bản · Thống kê · Cấp số · Thiết lập* (một số thẻ chỉ hiện theo quyền).
- **Việc hay làm nhất — Vào sổ văn bản đến:**
  1. Vào **Văn bản đến**, kiểm tra số đến dự kiến.
  2. Bấm vào sổ, nhập cơ quan ban hành (có gợi ý khi gõ), số ký hiệu, ngày văn bản, trích yếu, độ khẩn/mật, tệp đính kèm.
  3. Giao chủ trì xử lý và đặt hạn; lọc nhanh tại phạm vi **Chờ tôi chỉ đạo/xử lý** hoặc ô **Quá hạn xử lý**.
- **Nhầm lẫn hay gặp:**
  - Quên chọn **năm sổ** khi tìm văn bản năm trước.
  - Xuất danh sách văn bản mật ra CSV sẽ **bị che trích yếu** — đây là hành vi bảo vệ đúng, không phải lỗi mất chữ.
  - Phân hệ `docs` là **văn bản hành chính (công văn đến/đi)**, không phải trình soạn thảo Word cộng tác (soạn thảo cộng tác nằm ở mục tài liệu trong `drive`).
  - **Chưa làm được:** theo dõi vị trí lưu bản cứng chi tiết theo kho/hộp/sổ lưu (`storage_id`).

---

## 2. Đề xuất (`requests` — `/requests`)

- **Làm được gì:** lập, trình duyệt, theo dõi và in phiếu đề xuất theo từng loại có sẵn; có các thẻ *Cần tôi duyệt · Quá hạn · Tôi tạo · Tôi theo dõi · Tôi đã xử lý · Đã đánh dấu · Đã lưu nháp · Phòng tôi · Tất cả*.
- **Việc hay làm nhất — Lập & gửi một đề xuất:**
  1. Bấm **Tạo đề xuất**, chọn đúng **Loại đề xuất**.
  2. Điền các trường bắt buộc của biểu mẫu, đính kèm tệp liên quan.
  3. Lưu nháp (nếu chưa xong) hoặc gửi duyệt; theo dõi tiến trình và bình luận ngay trong trang chi tiết `/requests/:id`.
- **Nhầm lẫn hay gặp:**
  - Tưởng *"Đã lưu nháp"* là đã gửi sếp — nháp nằm riêng ở thẻ **Đã lưu nháp**, người duyệt chưa thấy.
  - Người duyệt đi công tác → phải cấu hình **Ủy quyền** (`delegation`) để phiếu tự hiện ở mục *Cần tôi duyệt* của người thay.
  - **Chưa làm được:** gửi **đề xuất tự do (`direct`)** không gắn vào loại đề xuất đã dựng trước.

---

## 3. Công việc (`tasks` — `/tasks`)

- **Làm được gì:** giao, nhận, theo dõi công việc cá nhân/dự án qua **4 chế độ xem**: *Danh sách · Kanban · Gantt · Lịch tháng*, kèm công việc lặp lại và báo cáo tiến độ.
- **Việc hay làm nhất — Giao việc & báo cáo kết quả:**
  1. Chọn phạm vi (*Tôi chủ trì / Tôi giao / Tôi phối hợp / Phòng tôi quản lý*).
  2. Tạo việc, chọn người chủ trì, hạn hoàn thành, mức ưu tiên/cờ Khẩn–Quan trọng, dự án/nhóm việc.
  3. Trên **Kanban**, kéo thẻ đổi trạng thái hoặc chuyển nhóm việc; xem phụ thuộc `FS/SS/FF/SF` và mốc dự án trên **Gantt** (xuất được Excel).
- **Nhầm lẫn hay gặp:**
  - **Không kéo thẳng thẻ Kanban sang cột "Chờ duyệt" hoặc "Hoàn thành"** — hệ thống chặn có chủ đích; phải bấm mở việc để **Báo cáo kết quả / Duyệt**.
  - Việc **không có hạn hoàn thành** sẽ không xuất hiện trên chế độ **Lịch tháng**.
  - Mặc định danh sách lọc **"Đang mở"** — nếu tìm không thấy việc đã xong, hãy đổi bộ lọc trạng thái.
  - **Chưa làm được:** trường tùy chỉnh dạng bảng/công thức trong công việc và trạng thái *Thất bại* có danh mục lý do.

---

## 4. Cuộc họp (`meetings` — `/meetings`)

- **Làm được gì:** quản lý 6 thẻ: *Lịch công tác tuần · Cuộc họp của tôi · Cuộc họp lặp lại · Phòng họp · Thống kê họp · Mẫu văn bản*; in trực tiếp giấy mời, biên bản, kết luận tại `/meetings/:id/print`.
- **Việc hay làm nhất — Đặt lịch họp & in giấy mời:**
  1. Ở **Lịch công tác tuần**, bấm **Đặt lịch họp** (hoặc nút **+** ngay trên lưới phòng).
  2. Nhập tiêu đề, thời gian, chọn phòng họp (hệ thống tự tránh trùng cả với lượt đặt bên `booking`), thêm thành viên/khách mời.
  3. Sau cuộc họp, mở trang chi tiết `/meetings/:id` để cập nhật biên bản, kết luận và bấm in khổ A4.
- **Nhầm lẫn hay gặp:**
  - Tìm phòng họp bị báo trùng dù trên Lịch họp không thấy → phòng đó đã được đặt ở phân hệ **Đặt phòng & xe (`booking`)** (hai nơi dùng chung kiểm tra trùng).
  - Trình duyệt chặn cửa sổ bật lên không ảnh hưởng trang in mới (`/meetings/:id/print` mở ngay cùng tab).
  - **Chưa làm được:** gọi video trực tuyến ngay trong phần mềm và tự tạo nhóm loại cuộc họp tùy chỉnh ngoài 7 loại mặc định.

---

## 5. Bảng tin & Kho tri thức (`news` — `/news`, `/news/kb`, `/news/unit`)

- **Làm được gì:** 3 khu riêng — **Bảng tin** (*Bảng tin · Thông báo · Sự kiện · Bình chọn · Hỏi–Đáp · Sáng kiến–Góp ý*), **Kho tri thức** (cây tài liệu có phiên bản & **xác nhận đã đọc**), và **Trang Đơn vị**.
- **Việc hay làm nhất:**
  1. **Đọc thông báo bắt buộc:** tick ô **"Quan trọng chưa xác nhận"** ở Bảng tin để không bỏ sót thông báo cần bấm xác nhận.
  2. **Đăng bài kho tri thức:** vào `/news/kb`, soạn bài đúng chuyên mục; **hệ thống đã có cổng duyệt bài tri thức trước khi đăng** *(mới bổ sung 30/12, commit `cb2f627`)*.
- **Nhầm lẫn hay gặp:**
  - Tìm lại bài nháp/bị trả lại không thấy trên Bảng tin chung → đổi bộ lọc **Trạng thái** sang *Nháp của tôi / Chờ duyệt của tôi*.
  - Nhầm **Kho tri thức (`/news/kb`)** với **Kho tài liệu (`drive`)**: *Kho tri thức* dùng để đăng bài quy chế/hướng dẫn cho mọi người đọc và xác nhận; *Drive* dùng để lưu trữ/chia sẻ tệp làm việc.
  - **Chưa làm được:** cờ đóng/mở kênh riêng (tách khỏi xóa kênh).

---

## Mẹo chung tiết kiệm thời gian

- Mọi bộ lọc quan trọng đều nằm trên **thanh địa chỉ (URL)** — sao chép đường dẫn gửi cho đồng nghiệp để mở đúng góc nhìn đó.
- Nếu vừa được quản trị cấp thêm quyền mà chưa thấy nút/thẻ mới, bấm **Tải lại trang (F5)**.
