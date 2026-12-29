# Base THẬT của Ban có bao nhiêu app — đo ngày 29/12/2026

> Đọc từ bảng chọn ứng dụng trong **tài khoản Base thật của Ban**, qua trình duyệt HCTH đã
> đăng nhập sẵn. Không phải suy từ tài liệu. Chỉ ghi **tên app và địa chỉ**, không lấy một
> dòng dữ liệu nghiệp vụ nào.

## Kết quả: **22 app**, không phải 42

Danh mục 45 module dựng từ tài liệu (`DANH-MUC-APP-BASE.md`) là **toàn bộ sản phẩm Base bán
ra**. Ban chỉ dùng 22 trong số đó. 23 app kia Ban **không có**, nên làm lại chúng là công bỏ đi.

| App trong Base của Ban | Địa chỉ | Phân hệ CloneBase |
|---|---|---|
| Nhân sự | `hrm.base.vn` | `hrm` |
| Cổng nhân viên | `me.base.vn` | **CHƯA CÓ** |
| Tính Lương | `payroll.base.vn` | `payroll` |
| Chấm công | `checkin.base.vn` | `attendance` |
| Quản lý tài sản | `asset.base.vn` | `assets` |
| Hội nhập | `onboard.base.vn` | `onboarding` |
| Nghỉ Phép và Vắng mặt | `timeoff.base.vn` | `timeoff` |
| Quản lý công (Nâng cao) | `schedule.base.vn` | **CHƯA CÓ** |
| Bảo hiểm Xã hội Việt Nam | `vss.base.vn` | **CHƯA CÓ** |
| Quản lý thuế thu nhập cá nhân | `pit.base.vn` | **CHƯA CÓ** |
| Công việc và dự án | `wework.base.vn` | `tasks` |
| Phê duyệt và Đề xuất | `request.base.vn` | `requests` |
| Quy trình | `workflow.base.vn` | `workflow` |
| Trung tâm liên kết | `process.base.vn` | **CHƯA CÓ** |
| Trang chủ | `home.base.vn` | `dashboard` |
| Không gian số | `xspace.base.vn` | **CHƯA CÓ** |
| Chat nhóm | `message.base.vn` | `chat` |
| Tài liệu | `drive.base.vn` | `drive` |
| Tài khoản | `account.base.vn` | `admin` |
| Chữ ký điện tử | `sign.base.vn` | `esign` |
| Dữ liệu hợp nhất | `table.base.vn` | `tables` |
| Lưu trữ | `drivepro.base.vn` | **CHƯA CÓ** |

## 7 app Ban đang dùng mà CloneBase chưa có

| App | Địa chỉ | Ghi chú |
|---|---|---|
| Cổng nhân viên | `me.base.vn` | Cổng nhân viên — trang riêng của từng người, khác `portal` |
| Quản lý công (Nâng cao) | `schedule.base.vn` | Quản lý công nâng cao — đúng nguồn dữ liệu `payroll` và `timeoff` đang hụt |
| Bảo hiểm Xã hội Việt Nam | `vss.base.vn` | BHXH — **bắt buộc theo quy định**, Ban đang dùng thật |
| Quản lý thuế thu nhập cá nhân | `pit.base.vn` | Thuế TNCN — `payroll` đang hụt chính sách thuế từng người |
| Trung tâm liên kết | `process.base.vn` | Trung tâm liên kết — nối các quy trình với nhau |
| Không gian số | `xspace.base.vn` | Không gian số |
| Lưu trữ | `drivepro.base.vn` | Lưu trữ — khác `drive`, là kho lưu trữ dài hạn |

## Sửa lại kế hoạch phase 10

`PHASE-10-KE-HOACH.md` xếp **VSS vào đợt C (để sau cùng)** với lý do "thường nộp qua cổng
BHXH, không qua hệ nội bộ". **Sai**: Ban có `vss.base.vn` trong tài khoản và đang dùng.
Tương tự, đợt C còn có Finance, Expense, Income, BankFeeds, Referral — Ban **không có app nào**
trong số đó. Cả đợt C gần như **bỏ được**, trừ VSS phải đưa lên đợt A.

Đợt A và B cũng phải lọc lại: Service, Reward, Knowledge, Timesheet, Overtime, Hourly, Case —
Ban **không có**. Giữ lại: Schedule, PIT, Process, Xspace.

### Số còn lại sau khi lọc theo thực tế

| | Trước (suy từ tài liệu) | Sau (đo từ Base của Ban) |
|---|---:|---:|
| App Base phải làm thêm | 18 | **7** |

Giảm 11 app. Đây là lý do phải đối chiếu sản phẩm thật trước khi hứa tiến độ.

## Chiều ngược lại: CloneBase đang có thứ Base của Ban không có

`recruit`, `goals`, `news`, `meetings`, `booking`, `kpi`, `training`, `portal` — tám phân hệ
này không có app tương ứng trong tài khoản Base của Ban. Cộng với `citizen`, `gpmb`, `ipm`,
`delegation` vốn là nghiệp vụ riêng. Nghĩa là so với **Base mà Ban đang thực sự dùng**,
CloneBase đã vượt ở nhiều chỗ, không chỉ đuổi theo.

> Bản chụp màn hình và dữ liệu nghiệp vụ KHÔNG nằm trong kho này: để ở
> `D:\code banqlda\doi-chieu-base-lark\ban-chup\`, ngoài mọi kho Git.

