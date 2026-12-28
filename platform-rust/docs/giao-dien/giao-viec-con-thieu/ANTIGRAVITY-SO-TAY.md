# Giao Antigravity — Sổ tay sử dụng cho cán bộ (24 phân hệ)

> Ngày giao: 28/12/2026. Worktree `D:\code banqlda\CloneBase-ag`, nhánh `docs/antigravity-so-tay`.
> **Đợt này KHÔNG sửa mã.** Chỉ viết tài liệu. Lý do ở mục 2.

## 1. Việc cần làm

Hệ thống đã gần đủ chức năng (giao diện còn thiếu: **1 việc / 2297 chức năng**) nhưng **chưa có
sổ tay cho người dùng cuối**. Kho chỉ có `docs/04-HUONG-DAN-CAI-DAT-VAN-HANH.md` — đó là tài liệu
cài đặt cho người quản trị máy chủ, không phải hướng dẫn cho cán bộ ngồi làm việc hằng ngày.

Viết **`platform-rust/docs/so-tay/<phân hệ>.md`** cho 24 phân hệ dưới đây, mỗi tệp theo khuôn:

```
# <Tên tiếng Việt của phân hệ>

> Dành cho: <ai dùng - ví dụ "cán bộ phòng HC-TH", "trưởng phòng duyệt">
> Vào ở đâu: <đường dẫn trong hệ thống>

## Làm được gì
<3-6 câu, ngôn ngữ của người làm hành chính, không dùng từ kỹ thuật>

## Các việc thường làm
### 1. <Tên việc, ví dụ "Trình một đề xuất mua sắm">
- Bước 1 ... (nêu đúng tên nút, tên cột, tên tab như trên màn hình)
- Bước 2 ...
> Lưu ý: <điều dễ sai>

### 2. ...

## Ai thấy được gì
<giải thích phân quyền bằng lời thường: ai xem được, ai sửa được, ai duyệt>

## Khi gặp trục trặc
<các thông báo lỗi hay gặp và cách xử lý>
```

**24 phân hệ:** `admin` `assets` `attendance` `automation` `booking` `chat` `dashboard` `delegation`
`docs` `drive` `esign` `goals` `kpi` `meetings` `news` `onboarding` `portal` `recruit` `requests`
`tables` `tasks` `timeoff` `training` `workflow`

Thêm một tệp `platform-rust/docs/so-tay/00-BAT-DAU.md`: đăng nhập, xác thực hai lớp, đổi mật khẩu,
thanh điều hướng, tìm nhanh (Ctrl + K), bảng lệnh (Ctrl + Shift + K), thông báo, dùng trên điện thoại.

### Việc phụ, làm sau khi xong 24 tệp trên
`platform-rust/mockups/admin.html` — phân hệ quản trị là phân hệ duy nhất chưa có bản vẽ mockup
(28 phân hệ kia đều có). Dựng theo `platform-rust/docs/lark/00-design-system.md` và
`platform-rust/mockups/00-design-system.html`.

## 2. Vì sao đợt này không sửa mã

**Sáu phiên đang chạy song song tại máy** (`base-lark/w2` … `w7`) và giữa chúng đã chia hết
**cả 29 phân hệ** — xem `giao-viec-base-lark/PHAN-CONG-DOT-2.md`. Đợt gộp hôm 28/12 phải xử lý
11 xung đột vì hai phiên cùng sửa một tệp, trong đó 2 chỗ nếu để nguyên là vỡ build. Thêm một
phiên sửa mã nữa lúc này chỉ đẻ thêm xung đột.

Vì vậy đợt này Antigravity giữ đúng lane mà `CLAUDE.md` §4 cho phép: **tài liệu và mockup**.
Lane này tự hợp nhất được khi chỉ động vào `docs/` và `mockups/`.

## 3. Ba vùng cấm tuyệt đối

### 3.1. Năm phân hệ KHÔNG được mở (`CLAUDE.md` §4)

Antigravity gửi dữ liệu về Google, nên **không đọc, không mở, không nhắc nội dung tệp** của:
`hrm` (hồ sơ nhân sự) · `payroll` (tiền lương) · `citizen` (tiếp công dân) ·
`gpmb` (giải phóng mặt bằng) · `ipm` (dự án đầu tư).

Sổ tay của 5 phân hệ này **không nằm trong bản giao việc này** — phiên chạy tại máy sẽ viết.
Nếu một việc ở phân hệ được phép có liên quan tới 5 phân hệ đó (ví dụ đề xuất gắn với hồ sơ
nhân sự), chỉ nhắc tên phân hệ, **không mô tả trường dữ liệu, không mở tệp của nó**.

### 3.2. Không sửa mã, không chạm dữ liệu

Chỉ được ghi vào `platform-rust/docs/so-tay/**` và `platform-rust/mockups/admin.html`.
**Không** sửa `crates/**`, `web/src/**`, `migrations/**`, `server/**`, `scripts/**`.
**Không** mở `.env`, `data/`, `data-demo/`; không chạm `auth`, `rbac` ở bất kỳ đâu.

Được **đọc** `web/src/views/<phân hệ>/**` của 24 phân hệ trên để biết nút nào tên gì — đọc thôi,
không sửa. Được đọc `docs/giao-dien/<phân hệ>.md` (mục 2 liệt kê đủ chức năng và tuyến API).

### 3.3. Không bịa

Mỗi bước trong sổ tay phải **có thật trên màn hình**. Không viết theo trí nhớ về Base hay Lark,
không mô tả nút chưa tồn tại. Chức năng nào bảng đối chiếu ghi là "Một phần" thì nói rõ phần nào
chưa dùng được. Không chèn ảnh chụp màn hình có dữ liệu thật — nếu cần ví dụ thì đặt tên giả
kiểu "Nguyễn Văn A", "Phòng Kỹ thuật".

## 4. Xong một tệp thì làm gì

Commit và push ngay vào nhánh `docs/antigravity-so-tay` — mỗi tệp một commit, đừng dồn.
**Không** `checkout` nhánh khác, **không** đụng `main`, **không** xóa worktree nào.
Không đẩy NotebookLM (việc đó cần token, để phiên tại máy làm).
