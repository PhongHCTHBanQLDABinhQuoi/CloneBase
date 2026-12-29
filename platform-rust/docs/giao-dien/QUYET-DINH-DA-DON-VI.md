# HCTH chốt mô hình đa đơn vị — 29/12/2026

## Nguyên văn quyết định

> "sẽ chia ra admin tổng cả hệ thống sẽ phân cấp mỗi cơ quan là 1 admin của cơ quan đó,
> được dùng những ứng dụng nào, admin đó có mọi quyền ở phần dữ liệu của cơ quan họ nhưng
> không có thấy hay quyền ở cơ quan khác"

HCTH **không chọn chữ cái A/B/C** mà mô tả **yêu cầu**. Đọc ra bốn điều:

| | Yêu cầu |
|---|---|
| **Y1** | Có **admin tổng** cho cả hệ thống |
| **Y2** | Admin tổng phân cấp: mỗi cơ quan **một admin của cơ quan đó** |
| **Y3** | Admin tổng quyết cơ quan đó **được dùng những ứng dụng nào** |
| **Y4** | Admin cơ quan có **mọi quyền** trên dữ liệu cơ quan mình, **không thấy và không có quyền** ở cơ quan khác |

## Vì sao điều này chốt luôn cách lưu trữ là C

**Y4 là yêu cầu nặng nhất**, và hai cách lưu trữ đáp ứng nó rất khác nhau:

- **Cách B** (chung CSDL, thêm `org_id`): Y4 chỉ đúng **nếu cả 4.848 câu SQL đều đúng**.
  Một câu quên `org_id` là admin cơ quan này đọc được hồ sơ công dân của cơ quan khác.
  Không có cách nào kiểm chứng bằng máy rằng cả 4.848 câu đều đúng.
- **Cách C** (mỗi cơ quan một CSDL): Y4 **không thể vi phạm**. Không phải vì mã đúng, mà vì
  dữ liệu cơ quan khác **không nằm trong CSDL đang mở**. Quên mệnh đề `WHERE` cũng không rò
  được.

→ **Chốt cách C**, cộng thêm một **mặt phẳng điều khiển** (control plane) cho Y1–Y3: một
CSDL riêng nhỏ giữ danh bạ cơ quan, quyền dùng ứng dụng, và tài khoản admin tổng.

Y1, Y2, Y3 là thứ C chưa có sẵn — phải dựng. Y4 thì C cho không.

## Đã kiểm: ba thứ này CHƯA CÓ GÌ (đo 29/12)

Theo đúng quy tắc "đọc mã trước khi ghi vào danh sách thiếu" — hôm nay đã năm lần ghi nhầm
thứ đã có thành thứ còn thiếu:

| Thứ | Tìm bằng | Kết quả |
|---|---|---|
| Bật/tắt ứng dụng theo cơ quan | `modules.enabled`, `app_enabled`, `enabled_modules` | **0 kết quả** |
| Cấp siêu quản trị | `super_admin`, `is_super`, `ROLE_SUPER` | **0 kết quả** |
| Siêu dữ liệu ứng dụng ở bộ định tuyến | `meta:`, `module:`, `perm:` trong `router/index.js` | **0 kết quả** |

Admin hiện nay **phẳng một cấp**: `admin.rs:454` — có vai trò mã `admin` là xong, không có
khái niệm "admin của cơ quan nào".

Nhưng **vai trò thì đã cấu hình được** (`POST/PUT/DELETE /api/admin/roles`, mã tự đặt, gán
quyền cùng transaction) — nên Y2 không phải dựng từ số không, chỉ cần buộc vai trò admin
vào phạm vi một cơ quan.

## Một điều tôi ĐOÁN, cần HCTH xác nhận khi tới nơi

**Admin tổng có cần ĐỌC DỮ LIỆU của các cơ quan không, hay chỉ QUẢN LÝ họ?**

- Chỉ quản lý (tạo cơ quan, đặt quyền dùng ứng dụng, khoá, đặt lại admin cơ quan) → cách C
  chạy gọn, mặt phẳng điều khiển không bao giờ chạm dữ liệu nghiệp vụ.
- Có đọc dữ liệu (ví dụ báo cáo tổng hợp nhiều cơ quan) → phải gộp dữ liệu qua nhiều CSDL,
  là việc thật và không nhỏ.

**Tôi giả định là CHỈ QUẢN LÝ** và làm theo hướng đó, vì nó khớp với Y4: admin tổng mà đọc
được dữ liệu mọi cơ quan thì chính nó thành chỗ rò. Nếu HCTH cần báo cáo tổng hợp, nói sớm
vì nó đổi thiết kế mặt phẳng điều khiển.

## Thứ tự làm

1. **Sổ đăng ký ứng dụng** — mỗi phân hệ một mã, một tên, nhóm quyền của nó. Chưa có gì để
   bật/tắt nếu chưa có danh sách ứng dụng là cái gì.
2. **Quyền dùng ứng dụng theo cơ quan** — chặn ở backend trước (một lớp duy nhất trên tuyến),
   giao diện ẩn menu sau.
3. **Mặt phẳng điều khiển** — CSDL danh bạ cơ quan + admin tổng + trang tạo cơ quan mới.
4. **Bộ định tuyến theo tên miền** — tên miền nào → CSDL nào.
5. **Quy trình tạo cơ quan mới** — gieo vai trò, quyền, danh mục địa bàn (chỗ `gpmb/config.rs`
   đang để treo chính là đây).

Bước 1 không đụng dữ liệu, không đổi hành vi — làm được ngay.
