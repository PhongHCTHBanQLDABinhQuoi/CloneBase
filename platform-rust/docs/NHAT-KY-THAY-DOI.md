# Nhật ký thay đổi — dành cho người dùng

> Cập nhật **30/12/2026** (Đợt dài 7 — Việc 3). Tổng hợp từ lịch sử `main`, **viết theo góc nhìn
> người dùng và người quản trị** (không chép thông điệp kỹ thuật).

---

## Ngày 30/12/2026

### Thêm được gì
- **Tạo cơ quan mới chỉ trong một thao tác (A6):** người vận hành không còn phải ghi mật khẩu quản
  trị ra tệp văn bản — quản trị viên đầu tiên tự đặt mật khẩu qua **liên kết một lần**.
- **Định tuyến nhiều cơ quan theo tên miền (A5):** mỗi cơ quan chạy tách biệt hẳn trên một tiến
  trình và thư mục dữ liệu riêng. Gõ tên miền lạ sẽ bị từ chối thay vì rơi nhầm sang cơ quan khác.
- **Bật / tắt phân hệ theo từng cơ quan (A4):** đã có đường lưu cấu hình ứng dụng nào một cơ quan
  được phép dùng hay bị chặn.
- **Vai trò quản trị phân cấp cha–con (A3):** cho phép xây dựng vai trò quản lý theo phạm vi đơn
  vị/phòng ban thay vì chỉ một cấp quản trị phẳng.
- **Cổng duyệt bài trong Kho tri thức (`news_kb`):** bài hướng dẫn, quy chế mới phải qua bước duyệt
  trước khi hiển thị rộng rãi cho toàn cơ quan.
- **Đưa khuôn cấu hình lên tầng lõi (B1 + B2):** sẵn sàng nhân rộng cơ chế *"mặc định hệ thống +
  cơ quan tự ghi đè"* cho nhiều phân hệ hơn.
- **Gỡ tên cơ quan mẫu đóng cứng (2 đợt):** đã gỡ **46/71 chỗ** (`22` ở đợt 1, `24` ở đợt 2) khỏi
  văn bản, ký số, KPI, cuộc họp, tài khoản… để cơ quan mới không bị lẫn tên đơn vị đầu tiên *(còn
  25 chỗ tiếp tục gỡ)*.
- **Gỡ phông chữ tải từ Google:** giao diện tự chứa hoàn toàn, chạy ổn trong mạng nội bộ không có
  Internet.
- **Bộ sổ tay và bản đồ sản phẩm:** hoàn chỉnh sổ tay người dùng, sổ tay quản trị cơ quan, sổ tay
  vận hành/phục hồi, bản giới thiệu sản phẩm trung thực và **46 mockup** tự chứa (đã soát tương phản
  AA, vùng bấm 44px, điều hướng bàn phím, hiển thị điện thoại 375px, trạng thái rỗng/đang tải/lỗi ở
  8 màn chính, và kiểu in A4 cho 14 màn văn bản/báo cáo/biên bản).
- **Trạng thái kiểm thử hiện tại:** **34 bộ kiểm, 0 lỗi, 4.709 phép kiểm** *(đã thêm bộ
  `tao-co-quan`; đồng bộ số liệu Đợt dài 8)*.

### Sửa được gì
- **Vá hai lỗi máy chủ 500 âm thầm** và **sửa lỗi gieo quyền ở phân hệ Quy trình** khiến một số thao
  tác trước đây bị từ chối mà không báo rõ.
- **Hợp nhất hai động cơ công thức trùng lặp** để tránh tính ra hai kết quả khác nhau giữa các màn.
- **Tìm ra và khoanh vùng lỗi minh chứng KPI luôn rỗng**, đồng thời lập kiểm kê các chỗ nuốt lỗi
  truy vấn để xử lý triệt để.
- **Sửa lại toàn bộ số liệu đối chiếu Base & Lark** cho trung thực hơn (gồm phát hiện Lark `bitable`
  thực sự mở API dựng khuôn, cập nhật số API công khai Base 176 và Lark 980).

### Còn gì chưa xong
- Chưa có giao diện web để quản trị danh bạ nhiều cơ quan, bật/tắt phân hệ hay tạo cơ quan mới
  (hiện mới có công cụ dòng lệnh và mockup).
- Một số thao tác **ghi cấu hình** (`settings`, `mail`, `logo`, phục hồi sao lưu) vẫn cần tiến
  trình Node chạy kèm.
- Giao diện cấu hình **quyền cấp dòng / cấp cột** cho Bảng dữ liệu (`tables`) chưa hoàn thiện.
- Còn **25/71** chỗ đóng cứng tên cơ quan chưa gỡ hết.

---

## Ngày 29/12/2026

### Thêm được gì
- **Phân quyền dòng & cột cho Bảng dữ liệu (`tables`):** backend đã chặn xem/sửa/tải tệp/tìm kiếm/
  xuất tệp/thống kê theo đúng dòng và cột người dùng được phép (chưa có màn hình cấu hình UI).
- **Cơ chế khóa bật/tắt ứng dụng theo cơ quan (A2):** nền móng để mỗi cơ quan chỉ thấy đúng những
  phân hệ họ cần.
- **Bổ sung kết nối TLS và danh sách máy chủ cho phép cho webhook của Tự động hóa (`automation`).**
- **Khởi động kế hoạch đa cơ quan** theo bốn yêu cầu HCTH chốt (admin tổng, phân cấp admin từng cơ
  quan, kiểm soát ứng dụng được dùng, cô lập dữ liệu tuyệt đối).

### Sửa được gì
- **Vá lệch giữa Rust và Node** ở hành động tạo/chuyển bước `workflow` từ Tự động hóa và ở công
  thức tính của `requests`/`workflow`.
- **Rà soát và đính chính nhiều nhận định sai trước đó** (phát hiện sổ đăng ký ứng dụng, kho tri
  thức, thi trắc nghiệm và tầng vận hành quy trình thực chất đã có sẵn trong kho).
