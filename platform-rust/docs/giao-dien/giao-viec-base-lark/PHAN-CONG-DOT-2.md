# Phân công đợt 2 — đạt mức Base / Lark (28/12/2026)

> Đọc `00-LUAT-CHUNG.md` trước. Sáu điều kiện XONG ở đó áp dụng nguyên vẹn.

## Đã xong trước đợt này

Danh sách **giao diện còn thiếu** (`CON-THIEU.md`, sinh từ 29 bảng đối chiếu) đã về
**1 việc / 2297 chức năng** — chỉ còn 1 dòng "một phần" ở `onboarding`. Nói cách khác phần
"bù giao diện" coi như hết; việc còn lại là **khoảng cách nghiệp vụ so với Base / Lark**,
nằm ở `BASE-LARK-CON-THIEU.md` (**217 mục**: 29 Cao · 99 Vừa · 89 Thấp).

Gói 1 (nền tảng) và gói 8 (quản trị, tự động hóa) đã chạy một đợt: xem bảng trạng thái ở đầu
`BASE-LARK-CON-THIEU.md`. Chỉ còn A5 (SSO — **chờ HCTH quyết**, cần thông tin hệ thống định danh
và cho phép thêm phụ thuộc HTTPS), A9, A10, T2, T3.

## Chia việc

Mỗi phiên một worktree riêng, một nhánh riêng. **Cách chia này cố ý tách các phân hệ dùng chung
tệp** — đợt trước gói 4 và gói 5 đụng nhau ở 9 tệp vì chia chồng lấn.

| Phiên | Thư mục | Nhánh | Gói | Phân hệ | Số mục |
|---|---|---|---|---|---:|
| w2 | `CloneBase-w2` | `base-lark/w2` | 02 | requests, workflow, esign, delegation | 32 |
| w3 | `CloneBase-w3` | `base-lark/w3` | 03 | hrm 🔒, onboarding, recruit, training | 35 + 1 dòng `CON-THIEU` |
| w4 | `CloneBase-w4` | `base-lark/w4` | 04 | payroll 🔒, goals, attendance, timeoff, kpi | 41 |
| w5 | `CloneBase-w5` | `base-lark/w5` | 05 | tables, drive, docs, news | 35 |
| w6 | `CloneBase-w6` | `base-lark/w6` | 06 + 01 | meetings, booking, tasks + portal, dashboard, chat | 28 |
| w7 | `CloneBase-w7` | `base-lark/w7` | 07 + phần dở của 08 | ipm 🔒, gpmb 🔒, assets, citizen 🔒 + A9, A10, T2, T3 | 25 + 4 |

🔒 = phân hệ có dữ liệu cá nhân. `CLAUDE.md` §4: **Antigravity không được chạm**; các phiên này
chạy tại máy nên làm được, nhưng vẫn **không** đưa PII / token / `.env` / `data/` lên Git hay Google.

## Ba điều bắt buộc, ngoài sáu điều kiện XONG

1. **Kiểm trước khi làm.** Tài liệu lập 25/12, từ đó đã gộp 5 nhánh lớn. Nhiều mục đã có người làm.
   Mở mã ra xem đã, rồi mới quyết định làm hay chỉ chấm lại.
2. **Chấm lại bảng đối chiếu kèm ngày VÀ GIỜ**, ở mục 2 và mục §4 của `docs/giao-dien/<phân hệ>.md`.
   Sửa xong chạy `node platform-rust/scripts/sinh-con-thieu.mjs`. Không sửa tay `CON-THIEU.md`.
3. **Chỉ commit và push nhánh của mình.** Không `checkout` nhánh khác, không đụng `main`,
   không xóa worktree của ai. Ghi vào báo cáo cuối: những tệp dùng chung mà mình đã sửa.

## Việc để HCTH quyết, các phiên đừng tự làm

- **A5 — Đăng nhập một lần (SSO).** Cần biết dùng hệ định danh nào và có cho thêm phụ thuộc HTTPS không.
- **Phân quyền vai trò.** Người có `admin.roles.manage` nhưng không phải quản trị hệ thống hiện vẫn
  thêm được mọi quyền (trừ `*`) vào vai trò, kể cả vai trò của chính mình. Siết hay không là việc riêng.
- **Khóa chuyển việc giữa nhóm khi dự án đã khóa sửa kết quả** — cả Node lẫn Rust đều chưa kiểm.
- **~31 tuyến lõi vẫn chạy bằng Node** (SSE, thư, bộ lập lịch): bỏ Node hẳn hay giữ làm nền.
