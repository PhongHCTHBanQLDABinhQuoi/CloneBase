# CÒN THIẾU — danh sách việc để hoàn thiện giao diện /ui

> Sinh bằng `node platform-rust/scripts/sinh-con-thieu.mjs` từ 29 bảng đối chiếu trong `platform-rust/docs/giao-dien/<phân hệ>.md` (28/12/2026). Đừng sửa tay: sửa bảng rồi sinh lại.
> Mỗi dòng là một thao tác người dùng còn thiếu hoặc mới làm một phần, kèm tuyến API tương ứng.
> **Thiếu** = chưa có trên màn hình. **Một phần** = có nhưng khuyết, cột Ghi chú nói khuyết gì.

**Tổng: 1 việc** — 0 thiếu hẳn, 1 mới một phần, trên 1 phân hệ (trong 2297 chức năng).

## ⛔ Ranh giới giao việc

`CLAUDE.md` §4: **Antigravity gửi dữ liệu về Google** nên KHÔNG được chạm 5 phân hệ có dữ liệu cá nhân:
**Hồ sơ nhân sự (hrm), Tiền lương (payroll), Tiếp công dân (citizen), Giải phóng mặt bằng (gpmb), Dự án đầu tư (ipm)**,
và không chạm `auth/rbac`, `.env`, `data/`. Các phân hệ đó (đánh dấu 🔒) phải do phiên chạy tại máy làm.

## Bảng tổng theo phân hệ

| Phân hệ | Chức năng | Có | Một phần | Thiếu |
|---|---|---|---|---|
| `onboarding` | 68 | 67 | 1 | 0 |
| `admin` | 118 | 118 | 0 | 0 |
| `assets` | 83 | 83 | 0 | 0 |
| `attendance` | 62 | 62 | 0 | 0 |
| `automation` | 46 | 46 | 0 | 0 |
| `booking` | 84 | 84 | 0 | 0 |
| `chat` | 61 | 61 | 0 | 0 |
| `citizen` 🔒 | 99 | 99 | 0 | 0 |
| `dashboard` | 60 | 60 | 0 | 0 |
| `delegation` | 30 | 30 | 0 | 0 |
| `docs` | 101 | 101 | 0 | 0 |
| `drive` | 88 | 88 | 0 | 0 |
| `esign` | 52 | 52 | 0 | 0 |
| `goals` | 44 | 44 | 0 | 0 |
| `gpmb` 🔒 | 65 | 65 | 0 | 0 |
| `hrm` 🔒 | 114 | 114 | 0 | 0 |
| `ipm` 🔒 | 111 | 111 | 0 | 0 |
| `kpi` | 85 | 85 | 0 | 0 |
| `meetings` | 90 | 90 | 0 | 0 |
| `news` | 100 | 100 | 0 | 0 |
| `payroll` 🔒 | 81 | 81 | 0 | 0 |
| `portal` | 48 | 48 | 0 | 0 |
| `recruit` | 87 | 87 | 0 | 0 |
| `requests` | 92 | 92 | 0 | 0 |
| `tables` | 90 | 90 | 0 | 0 |
| `tasks` | 98 | 98 | 0 | 0 |
| `timeoff` | 74 | 74 | 0 | 0 |
| `training` | 76 | 76 | 0 | 0 |
| `workflow` | 90 | 90 | 0 | 0 |
| **Tổng** | **2297** | **2296** | **1** | **0** |

---

## `onboarding` — Hội nhập – nghỉ việc · 1 việc (0 thiếu, 1 một phần)

| # | Trạng thái | Nhóm | Chức năng cần làm | API | Ghi chú |
|---|---|---|---|---|---|
| 1 | Một phần | Khởi tạo quy trình | Đổi **người phụ trách từng đầu mục** ngay trên bảng xem trước trước khi khởi tạo | POST /api/onboarding/processes `{ owners: { "<template_item_id>": userId } }` | (đổi được người phụ trách; không gỡ được người mặc định về "Chưa xác định" vì `POST /processes` bỏ qua `owners` rỗng/0, cần máy chủ; `StartModal.vue` chỉ cho xóa khi đầu mục chưa có người mặc định; chấm lại 26/12/2026 08:02) — `/ui` chỉ gửi giá trị khác mặc định và **bỏ qua giá trị rỗng**, nên không thể gỡ người phụ trách đã có. Đầu mục loại `read_ack`/`form` hiện chữ "Chính người mới" và máy chủ bỏ qua mọi `owners` cho chúng. Người được chọn phải đang hoạt động, nếu không → 400 "Người phụ trách đầu mục “…” không hợp lệ". |
