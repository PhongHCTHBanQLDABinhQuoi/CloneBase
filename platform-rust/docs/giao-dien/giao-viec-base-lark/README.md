# Tám gói đạt mức Base / Lark — 239 mục

Chia theo **mảng nghiệp vụ**, mỗi gói làm **trọn chức năng** (máy chủ + quyền + giao diện + kiểm thử +
đối chiếu + thử thật), không chia việc lẻ nữa. Luật chung: `00-LUAT-CHUNG.md`.

| Gói | Mảng | Phân hệ | Mục | Cao |
|---|---|---|---:|---:|
| [1](01-nen-tang-lam-viec.md) | Nền tảng làm việc | portal, dashboard, chat | 26 | 5 |
| [2](02-phe-duyet-quy-trinh.md) | Phê duyệt và quy trình | requests, workflow, esign, delegation | 32 | 6 |
| [3](03-nhan-su.md) | Nhân sự | hrm, onboarding, recruit, training | 35 | 4 |
| [4](04-cham-cong-luong-muc-tieu.md) | Chấm công, lương, mục tiêu | payroll, goals, attendance, timeoff, kpi | 41 | 1 |
| [5](05-van-thu-tai-lieu-bang.md) | Văn thư, tài liệu, bảng | tables, drive, docs, news | 35 | 7 |
| [6](06-hop-dat-cho-cong-viec.md) | Họp, đặt chỗ, công việc | meetings, booking, tasks | 24 | 3 |
| [7](07-du-an-dat-dai-tai-san.md) | Dự án, đất đai, tài sản | ipm, gpmb, assets | 25 | 3 |
| [8](08-quan-tri-tu-dong-hoa.md) | Quản trị và tự động hóa | admin, automation | 21 | 5 |
| | | **TỔNG** | **239** | **34** |

## Thứ tự nếu không chạy hết cùng lúc
**8** trước (quản trị thiếu màn hình thì khóa người dùng ra ngoài), rồi **1** (thứ người dùng nhìn thấy
mỗi sáng), rồi **2** (mạch sống của cơ quan), rồi **5** (ba cột Bảng dữ liệu), còn lại tùy nhu cầu.

## Lệnh giao
```
cd "D:\code banqlda\CloneBase"; claude --dangerously-skip-permissions "Doc platform-rust\docs\giao-dien\giao-viec-base-lark\00-LUAT-CHUNG.md roi lam theo platform-rust\docs\giao-dien\giao-viec-base-lark\01-nen-tang-lam-viec.md"
```
Đổi tên tệp cuối cho các gói khác. Tám gói không đụng tệp của nhau ở phần giao diện, nhưng **gói nào
cũng có thể đụng `crates/**`** — nên nếu chạy song song thì chạy tối đa 3–4 gói một lúc, và người gộp
phải gộp lần lượt, chạy lại kiểm thử sau mỗi lần.
