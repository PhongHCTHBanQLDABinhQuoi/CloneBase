# A6 — tạo cơ quan mới trong một thao tác

**Giả định đang dùng (HCTH chưa chốt):** admin tổng chỉ *quản lý* cơ quan, không đọc dữ liệu bên trong.
Vì vậy người vận hành không được cấp lại liên kết cho admin cơ quan đã dùng tài khoản. Đổi giả định
thì sửa `cap_lien_ket_admin` (`platform-core/src/bootstrap.rs`). Ai vào được đĩa máy chủ thì vẫn đọc
được CSDL; phần này chỉ ràng buộc các lệnh.

## Cách dùng

Đặt `CONTROL_DB`, `PORTED_MODULES`, `PORTED_CORE`, `UI_DIST_DIR`, `COOKIE_SECURE` **giống hệt** bộ
định tuyến đang chạy, rồi:

```powershell
dinh-tuyen tao <ma> "<tên cơ quan>" <thư-mục-trống> <tên-miền[,tên-miền]> <cau-hinh.json>
dinh-tuyen lien-ket <ma>                # cấp lại liên kết, khi admin chưa từng đặt mật khẩu
dinh-tuyen xoa <ma> --xac-nhan <ma>     # xoá hẳn, gồm cả tệp tải lên và BẢN SAO LƯU
```

`cau-hinh.json` (ba dòng đầu bắt buộc):

```json
{
  "co_quan_chu_quan": "…", "ten_ngan": "…", "dia_danh": "…",
  "phong_ban": [{ "ten": "…", "ma": "…" }],
  "chuc_danh": [{ "ten": "…", "ma": "…", "cap": 1 }]
}
```

Lệnh in một liên kết `…/ui/reset-password?token=…` dùng một lần, hạn 24 giờ. Bộ định tuyến đang chạy
nhận cơ quan mới trong vài giây, không sửa mã, không khởi động lại.

## Quyết định

- **Dựng từ migration**, không nhân bản CSDL đang chạy: không có đường nào mang theo dữ liệu thật.
  Migration và `seed_perms` còn chứa vài nội dung riêng của Ban QLDA Bình Quới (vị trí việc làm, mẫu
  bảng lương, vài nhãn nhắc phòng HCTH); `co_quan_moi.rs` gỡ hoặc không gieo cho cơ quan khác.
- **Liên kết đặt mật khẩu do admin tổng chuyển tay.** Cơ quan mới chưa có SMTP, và cổng Rust chưa tự
  gửi thư (hàng đợi thư do tiến trình Node xử lý, cơ quan mới không có Node). Gửi hỏng nửa chừng không
  làm hỏng cơ quan: chạy `lien-ket`.
- **Không có mật khẩu mặc định, không tệp mật khẩu.** CSDL chỉ giữ bản băm của mã.
- **`xoa` chỉ xoá thư mục do `tao` dựng** (tệp `.co-quan-tao`). Dữ liệu ghi vào danh bạ bằng `them`
  không bao giờ bị lệnh này xoá.
- Địa bàn trong phân hệ bồi thường: cơ quan có `org.place` khác "Bình Quới" nhận một phường theo địa
  danh đó, danh sách khu phố trống.

## Giới hạn

- Cơ quan mới không có Node: chỉ dùng được phần đã port Rust, qua giao diện `/ui` (phải có `web/dist`).
- Admin cơ quan phải tự gán vai trò cho các phân hệ không cho quyền `*` xem ngầm (bồi thường, lương).
- Còn nhãn đóng cứng tên phường Bình Quới trong mã (thẩm quyền đơn thư, nghỉ phép, KPI; địa danh giấy
  chứng nhận đào tạo; biểu mẫu công khai của `tables`). Chúng là chữ mặc định, không phải bản ghi; thuộc
  việc gỡ đóng cứng.
- Admin đầu tiên chưa có thư điện tử nên chưa dùng được "Quên mật khẩu" cho tới khi tự khai thư và cơ
  quan cấu hình SMTP (việc gửi thư vẫn cần Node).
- Xoá cơ quan không xoá bản sao lưu nằm ngoài thư mục cơ quan (bản chụp máy chủ, ổ sao lưu riêng).
- Một CSDL trống mở bằng `platform-web` đơn lẻ: cấp liên kết bằng `platform-web lien-ket-admin <địa chỉ>`.

Bộ kiểm: `tests/contract/tao-co-quan/`.
