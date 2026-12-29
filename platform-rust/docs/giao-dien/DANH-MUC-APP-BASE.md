# Danh mục toàn bộ app Base — đối chiếu với CloneBase

> Dựng **29/12/2026** bằng máy từ chỉ mục tài liệu hướng dẫn **chính thức** của Base
> (bản chụp help.base.vn có sẵn trong máy: **1270 bài / 45 module**). Đây là *khối lượng tài liệu*,
> KHÔNG phải số tính năng — một bài có thể tả một nút, một bài khác tả cả phân hệ. Dùng để
> **xếp ưu tiên** và thấy chỗ trống, không dùng để tính phần trăm hoàn thành.
>
> Không sao chép nội dung, mã, giao diện hay thương hiệu của Base (lệnh thường trực #3).

## Tóm tắt

| | Module | Bài tài liệu | Tỷ lệ khối tài liệu |
|---|---:|---:|---:|
| Có phân hệ đối ứng trong CloneBase | 24 | 911 | **72%** |
| **Chưa có đối ứng** | **18** | **340** | **27%** |
| Mục trùng / không phải app riêng | 3 | 19 | 1% |
| **Cộng** | **45** | **1270** | |

## 24 app đã có đối ứng

| App Base | Bài | Phân hệ CloneBase |
|---|---:|---|
| Base HRM | 131 | `hrm` |
| Base Wework | 93 | `tasks` |
| Base E-hiring | 88 | `recruit` |
| Base Workflow | 81 | `workflow` |
| Base Request | 62 | `requests` |
| Base Inside | 42 | `news` |
| Base Payroll | 41 | `payroll` |
| Base Asset | 39 | `assets` |
| Base Account | 38 | `admin` |
| Base Office | 32 | `docs` |
| Base Timeoff | 32 | `timeoff` |
| API, Webhook | 31 | `automation` |
| Base Message | 26 | `chat` |
| Base Goal | 24 | `goals` |
| Base Sign | 24 | `esign` |
| Base Checkin | 23 | `attendance` |
| Base Booking | 21 | `booking` |
| Base Review | 19 | `kpi` |
| Base Meeting | 16 | `meetings` |
| Base Onboard | 15 | `onboarding` |
| Base Square | 11 | `portal` |
| Base Test | 9 | `training` |
| Base Table | 7 | `tables` |
| Base Drive | 6 | `drive` |

## 18 app CHƯA có đối ứng

Xếp theo khối lượng tài liệu giảm dần. Cột cuối: chỗ này đã lộ ra trong bảng khoảng cách
hiện có dưới dạng một mục lẻ, nhưng thực chất là **thiếu cả một app**.

| App Base | Bài | Đã lộ ra ở khoảng cách nào |
|---|---:|---|
| Base Schedule | 71 | `payroll` “nguồn dữ liệu từ lịch ca” + `timeoff` “lịch vắng mặt phòng” |
| Base Service | 47 | — |
| Base Finance | 32 | — |
| Base Expense | 29 | — |
| Base Overtime | 25 | — |
| Base Timesheet | 21 | `payroll` “nguồn dữ liệu từ bảng chấm giờ” |
| Base Xspace | 19 | — |
| Base PIT | 17 | `payroll` “chính sách thuế riêng gán cho từng nhân sự” |
| Base Process | 16 | — |
| Base Income | 15 | — |
| Base Reward | 14 | — |
| Base Hourly | 12 | `attendance` “làm việc theo giờ (ca theo giờ, lương theo giờ)” |
| Base Knowledge | 7 | `docs` “kho tri thức dạng cây (không gian, trang con, mục lục)” |
| Base Case | 6 | — |
| Base BankFeeds | 4 | — |
| Base Referral | 2 | — |
| Base Run | 2 | — |
| Base VSS | 1 | — |

## Phát hiện đáng chú ý

**5 trong số 28 mục “còn phải làm” của bảng khoảng cách thực ra là THIẾU CẢ MỘT APP**, không
phải thiếu một nút:

- **Base Schedule** (71 bài) → hiện đang nằm trong bảng khoảng cách ở dạng: `payroll` “nguồn dữ liệu từ lịch ca” + `timeoff` “lịch vắng mặt phòng”
- **Base Timesheet** (21 bài) → hiện đang nằm trong bảng khoảng cách ở dạng: `payroll` “nguồn dữ liệu từ bảng chấm giờ”
- **Base PIT** (17 bài) → hiện đang nằm trong bảng khoảng cách ở dạng: `payroll` “chính sách thuế riêng gán cho từng nhân sự”
- **Base Hourly** (12 bài) → hiện đang nằm trong bảng khoảng cách ở dạng: `attendance` “làm việc theo giờ (ca theo giờ, lương theo giờ)”
- **Base Knowledge** (7 bài) → hiện đang nằm trong bảng khoảng cách ở dạng: `docs` “kho tri thức dạng cây (không gian, trang con, mục lục)”

Nghĩa là ước lượng công sức cho 28 mục đó **thấp hơn thực tế**: 5 mục trong đó là app riêng
của Base, không phải tính năng con. Cần tách ra ước lượng lại trước khi hứa tiến độ.

## Việc còn phải làm để có mốc đối chiếu thật

Bảng này mới chỉ đo **tài liệu**. Phần giao diện và hành vi (màn hình có những trường nào,
bấm vào thì gì xảy ra) chưa đo được, phải chụp từ sản phẩm thật. Bộ công cụ đã cài ở
`D:\code banqlda\doi-chieu-base-lark\` (ngoài mọi kho Git). Chờ HCTH quyết đường đăng nhập.

