# Ghi chú bộ mockup mặt phẳng điều khiển đa cơ quan (A3–A6)

> **Nhánh:** `thiet-ke/lark-con-lai`  
> **Phong cách chung:** tệp HTML/CSS/JS tĩnh tự chứa, không gọi mạng, không nhúng phông ngoài, theo
> design tokens tại [tokens.css](../lark/tokens.css). Tất cả dữ liệu đều là minh họa rõ ràng
> (*Cơ quan Thử Nghiệm A/B/C/D*, *Nguyễn Văn A*, `*.example.vn`).  
> **Liên kết màn hình A2 đã có sẵn:** [cau-hinh-phan-he-co-quan.html](../../../mockups/cau-hinh-phan-he-co-quan.html)
> (hai khóa `org.apps_use_allow` và `org.apps_use_block`, rỗng = cho hết, chặn thắng cho phép).

---

## 1. Danh bạ cơ quan (A4) — `mockups/danh-ba-co-quan.html`

- **Phục vụ việc nào:** **A4 — Mặt phẳng điều khiển** (màn hình đầu tiên admin tổng nhìn thấy sau
  khi mở mặt phẳng). Hiển thị tên cơ quan, mã, tên miền, số người dùng (minh họa), số phân hệ đang
  bật trên tổng **29**, admin cơ quan, trạng thái (*Đang hoạt động / Tạm khóa / Đang khởi tạo*), và
  nút **Vào cơ quan** mở ngăn chỉ chứa metadata quản trị cùng hai khóa `org.apps_use_allow` và
  `org.apps_use_block`.
- **Giả định đang ghi rõ trên màn hình:** admin tổng **chỉ quản lý**, không đọc dữ liệu nghiệp vụ
  bên trong từng cơ quan.
- **Chờ HCTH quyết:**
  1. Xác nhận admin tổng **chỉ quản lý** hay có cần màn hình báo cáo tổng hợp đọc chéo nhiều CSDL
     cơ quan (xem [QUYET-DINH-DA-DON-VI.md](QUYET-DINH-DA-DON-VI.md)).
  2. Thống nhất chính sách khi **Tạm khóa** một cơ quan: chỉ chặn đăng nhập mới hay cắt luôn các
     phiên/webhook/mã API đang chạy.
  3. Chốt xem ngăn quản trị có cần hiển thị thêm dung lượng CSDL / sao lưu gần nhất của từng cơ quan
     hay không.
