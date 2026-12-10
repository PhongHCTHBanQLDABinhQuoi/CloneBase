# D18 · Đặc tả Trung tâm Thông báo & Dòng Hoạt động (`d18-notifications`)

> Giao diện hợp nhất cho Thông báo hành động (`actionable notifications`), trạng thái kết nối SSE `/api/events` (cầu sự kiện A3) và luồng bài đăng **Quan trọng / Xác nhận đã đọc** từ phân hệ `news`. Mockup: [`../../mockups/d18-notifications.html`](../../mockups/d18-notifications.html).

## 1. Cấu trúc & Chức năng chính

1. **Bộ đếm chưa đọc & Trạng thái kết nối SSE (`A3 Event Bridge`):**
   - Hiển thị huy hiệu số thông báo chưa đọc trên topbar và dải trạng thái dòng sự kiện (`SSE Đang kết nối` / `Mất kết nối — thử lại`).
2. **4 Bộ lọc thông minh:**
   - *Tất cả* · *Chưa đọc* · *Quan trọng (cần xác nhận đọc)* · *Dòng hoạt động (Activity Feed)*.
3. **Thao tác trực tiếp trên từng thông báo (non-PII):**
   - Tin *Quan trọng* từ `news`: nút *"Xác nhận đã đọc"* gọi `POST /api/news/:id/read`.
   - Đề xuất chờ duyệt: liên kết nhanh sang chi tiết hoặc nút *"Mở duyệt nhanh"*.
   - Nút *"Đánh dấu tất cả đã đọc"* ở đầu danh sách (cập nhật badge tức thời).
4. **Quy tắc tách PII:** Tuyệt đối không đưa nội dung nhạy cảm của `citizen`, `gpmb`, `hrm`, `payroll` vào nội dung thẻ thông báo hay luồng hoạt động chung.
