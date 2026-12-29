# Lớp cấu hình — đo từ trình dựng quy trình của Base

> Đọc **29/12/2026** từ trang `Cài đặt` của một quy trình trong Base Workflow thật của Ban.
> Ghi **từ vựng tuỳ chọn** (Base cho cấu hình những gì), KHÔNG ghi giá trị Ban đã chọn,
> không ghi tên người, không ghi dữ liệu nghiệp vụ.

## Vì sao tệp này tồn tại

HCTH chỉ ra chỗ sai trong cách tôi đối chiếu: *"Workflow của Base chỉ là nơi cho các phần để
tôi kéo thả làm ra các quy trình đó, chứ ban đầu các quy trình đó không có."*

Đúng. Chụp màn hình một quy trình đã dựng xong thì vô nghĩa — vùng chính của nó còn trống.
Giá trị nằm ở **bảng tuỳ chọn** sinh ra nó. Đây là bảng đó.

## Mô hình quy trình của Base khác CloneBase ở gốc

| | Base Workflow | CloneBase Quy trình |
|---|---|---|
| Cách mô hình hoá | **Giai đoạn trên bảng Kanban** (kéo thả thẻ giữa cột) | **Bước tuyến tính** 1 → 2 → 3 |
| Trình dựng | Có | Có (`Tạo quy trình`: Thông tin · Các bước · Biểu mẫu · Quyền & tùy chọn · Mẫu email) |
| Rẽ nhánh Nếu / Ngược lại | Có | **Chưa** |
| Khối song song | Có | **Chưa** |

## 8 nhóm tuỳ chọn của một quy trình Base

| Nhóm | Tuỳ chọn | CloneBase |
|---|---|---|
| **Vai trò** | Người quản trị quy trình · Người giám sát · Quyền xem nhiệm vụ · Nhóm được xem · Nhóm được tạo nhiệm vụ | Có `Quyền & tùy chọn` — cần đối chiếu từng mục |
| **Tùy chỉnh quy trình** | ~18 công tắc (xem bảng dưới) | Một phần |
| **Hướng dẫn** | Mô tả chi tiết quy trình | Cần kiểm |
| **Lưu trữ nhiệm vụ** | Tự động / thủ công · điều kiện · lý do mặc định · bắt buộc nhập lý do | **Chưa thấy** |
| **Lịch làm việc** | Tính thời hạn theo **lịch làm việc riêng từng nhân viên** (3 tuỳ chọn, có cả xử lý khi nhân viên chưa có lịch) | **Chưa** — CloneBase tính theo lịch chung toàn cơ quan |
| **Hiển thị bảng** | Cách tải dữ liệu | Không áp dụng (chưa có bảng Kanban) |
| **Bộ đếm** | Mẫu `{counter}/{day}-{month}-{year}` · luôn cập nhật theo mẫu · thêm số 0 đứng đầu · số đếm hiện tại | Có bộ đếm — cần đối chiếu mẫu |
| **Webhook** | Theo **từng sự kiện**: `jobCreated`, `jobDone`, `jobFailed`, `jobForwarded`… | Cần kiểm |

### Nhóm "Tùy chỉnh quy trình" — chi tiết

Ghi chú việc đã hoàn thành · Chữ ký điện tử · Cho quản trị giai đoạn sửa công việc ·
Tuỳ chọn chỉnh sửa trường tuỳ chỉnh · Chặn xoá công việc sinh tự động · Cho sửa thời hạn ·
Cho xoá nhiệm vụ · Chặn cập nhật ở giai đoạn Hoàn thành/Thất bại · Tuỳ chọn hiển thị nhiệm vụ ·
Ảnh bìa · **In theo mẫu kèm mã QR** · **In tệp đính kèm với vị trí QR tuỳ chọn** ·
**Quy định vị trí mã QR** (Trên-Trái…) · In trường tuỳ chỉnh dạng tệp kèm QR ·
Cho xoá/sửa bình luận sau khi kết thúc · **Cấp số văn bản của Office** · Người trình văn bản cấp số

## Ba khoảng cách trong bảng đối chiếu thực ra nằm ở ĐÂY

| Mục đang ghi rời rạc | Thực ra là một tuỳ chọn của trình dựng quy trình |
|---|---|
| `docs` "Mã QR trên bản in" | 4 tuỳ chọn QR trong nhóm Tùy chỉnh quy trình |
| `esign` "Cấp số trong luồng ký" | "Cấp số văn bản của Office" + "Người trình văn bản cấp số" |
| `workflow`/`requests` "Luồng rẽ nhánh dạng cây" | Khác biệt mô hình gốc: giai đoạn Kanban vs bước tuyến tính |

Nghĩa là sửa ở tầng trình dựng thì **đóng được nhiều mục cùng lúc**, thay vì vá lẻ từng phân hệ.

## Hướng đã chốt

Không chép 22 quy trình thành dữ liệu cứng (Ban sẽ tắc khi cần quy trình thứ 23), cũng không
dựng lại toàn bộ không gian tuỳ chọn của Base (vô hạn). Mà: **dựng động cơ đủ rộng**, lấy
bảng tuỳ chọn trên làm thước đo độ rộng, rồi 22 quy trình hiện tại là dữ liệu đầu tiên chạy trên đó.

## Còn phải đo

Trang này mới là cấu hình **cấp quy trình**. Chưa đo: cấu hình **cấp giai đoạn** (mỗi giai đoạn
có người phụ trách, thời hạn, điều kiện chuyển tiếp gì) và **bảng loại trường** của biểu mẫu.
Hai cái đó mới là phần kéo thả thật sự. Làm tiếp ở lượt sau.

