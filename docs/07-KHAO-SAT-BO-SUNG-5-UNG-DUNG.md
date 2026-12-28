# KHẢO SÁT BỔ SUNG — 5 ứng dụng Base chưa khảo sát được đợt 07/12

**Ngày khảo sát:** 28/12/2026 · **Phương thức:** xem trực tiếp trên trình duyệt của HCTH (đã đăng nhập sẵn), **chỉ đọc, không bấm nút thay đổi, không lưu gì**.

> **Phạm vi thu thập:** chỉ cấu trúc chức năng, tên mục, tên cổng sự kiện, tên quy trình đã dựng.
> **KHÔNG** thu: họ tên, thư điện tử, ngày sinh, số liệu lương / bảo hiểm / thuế của bất kỳ cá nhân nào,
> nội dung công văn, tên công dân. Trên màn Base HRM có danh sách nhân sự đầy đủ — tài liệu này
> không chép một dòng nào trong đó.
>
> Bù vào chỗ `06-KHAO-SAT-THUC-TE-BASE.md` ghi *"chưa khảo sát được (không có quyền)"* cho
> **Process, HRM, Onboard, VSS, PIT**.

---

## 1. Kết luận chính

1. **Base Process là lỗ hổng thật, và là lỗ hổng đáng kể nhất.** 36 người dùng, 13 quy trình đã dựng
   và đang chạy, trong đó có những việc lõi của cơ quan: dự toán tổng bồi thường, giải ngân vốn,
   phân bổ dự toán, trình ký văn bản, thanh toán hợp đồng. Hệ thống mới **chưa có màn hình tương đương**.
2. **Nhưng không phải xây từ đầu.** Phân hệ `automation` của CloneBase đã có gần đủ phần lõi
   (sự kiện liên ứng dụng, webhook đến, luật, lần chạy, mẫu dựng sẵn). Cái thiếu chủ yếu là
   **trình dựng luồng dạng đồ thị khối** và một vài cổng sự kiện. Xem mục 3.
3. **Onboard, VSS, PIT: cài rồi nhưng chưa dùng.** Onboard không có một quy trình nào
   ("Không có dữ liệu — Hãy thêm quy trình"); VSS và PIT mọi chỉ số đều bằng 0.
   → Phân hệ `onboarding` của CloneBase đang có **68 chức năng**, nhiều hơn nhu cầu thật rất nhiều.
4. **HRM dùng thật**, cấu trúc đầy đủ, xem mục 4.

---

## 2. Base Process — chi tiết

Ba khu vực trong thanh bên: **Bước thực thi** · **Luồng thực thi** · **Quy trình**.

### 2.1. Quy trình = trình dựng luồng dạng đồ thị khối

Màn `process.base.vn/process/<id>` là một khung vẽ (canvas) có lưới, thu phóng, kéo khối từ
thanh bên trái thả vào, rồi **nối cổng ra của khối này vào cổng vào của khối kia** bằng dây.

Thanh bên trái có hai nhóm khối:

| Nhóm | Khối | Mô tả trên màn |
|---|---|---|
| **Nền tảng Base** | Base Workflow | Quy trình |
| | Base Request | Phê duyệt và Đề xuất |
| | Base Wework | Công việc và dự án |
| **Service tùy chỉnh** | Service đầu vào | Nhận dữ liệu từ bên ngoài |
| | Service đầu ra | Gửi dữ liệu ra bên ngoài |

Cổng sự kiện đọc được trên khối thật:

| Khối | Cổng ra |
|---|---|
| Base Request | `requestCreated` · `requestApproved` · `requestRejected` |
| Base Workflow | `jobCreated` · `jobDone` · `jobFailed` · `jobForwarded` |

**Ví dụ thật đang bật** — quy trình "HCTH - Trình ký văn bản": cổng `requestApproved` của nhóm đề xuất
*"Trình Ký Văn Bản tới UBND Phường"* nối sang khối quy trình *"8. Trình ký văn bản qua UBND…"*.
Nghĩa là: đề xuất được duyệt → tự sinh việc trong Quy trình. Mỗi quy trình có công tắc bật/tắt và nút Lưu lại.

### 2.2. 13 quy trình đã dựng

Dự toán tổng Bồi thường · Sửa chữa IT: Request → Workflow (2 bản, 1 tắt) · HCTH - Trình ký văn bản ·
KT - Giải Ngân Vốn · KT - Phân bổ dự toán · KT - Đăng ký tài khoản dự án · Mua sắm VPP (tắt) ·
Kiểm duyệt đề xuất mua sắm (2 bản) · Thanh toán hợp đồng mua bán · Office - Wework · Thanh toán hóa đơn.

Mỗi thẻ có hai nút: **Thiết lập** (mở khung vẽ) và **Chỉnh sửa** (sửa tên, mô tả, người quản lý).

### 2.3. Giám sát

- **Luồng thực thi** — ba tab: *Luồng thực thi* · **Luồng thất bại** · *Luồng có hiệu lực*;
  lọc theo quy trình và theo trạng thái. Mỗi dòng gắn với văn bản gốc đã kích hoạt nó,
  ghi rõ quy trình nào đang chạy và trạng thái.
- **Bước thực thi** — mức chi tiết hơn: từng bước của từng luồng, có trạng thái "Thành công",
  lọc theo người gửi, người nhận, quy trình và trạng thái.

---

## 3. Đối chiếu Process với phân hệ `automation` của CloneBase

**Đã có** (kiểm trong `crates/platform-web/src/automation*`):

- Sự kiện liên ứng dụng: `request.created` · `request.approved` · `request.rejected` ·
  `workflow.created` · `workflow.done` · `workflow.failed` · `task.created` · `task.done` ·
  `esign.completed` · `meeting.created` · `timeoff.approved` · `automation.failed`
- **Service đầu vào** ✔ — webhook đến `POST /api/public/automation/hooks/{id}` kèm khóa bí mật,
  luật chạy dưới quyền người lưu luật (`automation/hooks.rs`)
- Luật, bật/tắt, nhân bản, chạy thử, lịch sử lần chạy, mẫu dựng sẵn, kích hoạt theo lịch

**Còn thiếu so với Base Process:**

| # | Thiếu gì | Mức cần |
|---|---|---|
| P1 | **Trình dựng luồng dạng đồ thị khối**: khung vẽ, kéo thả khối, nối cổng ra → cổng vào. Hiện `automation` là dạng luật "sự kiện → hành động", không phải sơ đồ nối khối. | Cao |
| P2 | Cổng `workflow.forwarded` (Base có `jobForwarded`, ta chưa có sự kiện chuyển tiếp việc) | Vừa |
| P3 | Màn **Luồng thất bại** riêng + lọc theo quy trình/trạng thái; hiện mới có danh sách lần chạy chung | Vừa |
| P4 | Màn **Bước thực thi** — xem từng bước của từng luồng, không chỉ từng lần chạy | Vừa |
| P5 | **Service đầu ra** (gửi dữ liệu ra hệ thống ngoài) — cần kiểm lại trong danh sách hành động của luật | Cần kiểm |
| P6 | Khối `Wework` (công việc/dự án) làm **nguồn kích hoạt** — ta có `task.created`/`task.done`, cần đối chiếu đủ chưa | Cần kiểm |

---

## 4. Bốn ứng dụng còn lại

### Base HRM — đang dùng thật

Thanh bên: Danh sách nhân sự · Hợp đồng · Phát triển sự nghiệp · Bàn giao nghiệp vụ · Mã chấm công ·
Hồ sơ nhân viên · Đề xuất — nhóm **Chính sách** (Nghỉ phép · Bảo hiểm · Thuế · Phúc lợi) —
nhóm **Quy định** (Quy định làm việc · Tài sản trí tuệ) — nhóm **Thành tựu, ghi nhận**
(Giải thưởng · Chứng chỉ · Cột mốc · Ghi nhận · Bảng xếp hạng) — nhóm **Báo cáo** (Bảng lương · Báo cáo nhân sự).

Danh sách nhân sự có **7 khung nhìn dựng sẵn và cho thêm khung nhìn mới**: Tổng quan ·
Lương & đề nghị · Thuế & pháp lý · Chấm công & lịch làm việc · Đội nhóm & quản lý · Hồ sơ & liên hệ ·
Tất cả views · **+ Thêm view**.

> Đáng chú ý cho ta: **"Bàn giao nghiệp vụ"**, **"Phát triển sự nghiệp"**, **"Tài sản trí tuệ"**,
> **"Cột mốc"**, **"Bảng xếp hạng"** và cơ chế **khung nhìn do người dùng tự thêm** — cần đối chiếu
> với `hrm.md` xem đã có chưa.

### Base Onboard — **chưa dùng**

Màn chính: *"Không có dữ liệu — Hãy thêm quy trình"*. Thanh bên chỉ có Quy trình · Cài đặt ·
Danh sách quy trình (1 mục "Quy trình mặc định", rỗng).
Cột của bảng: Thời gian · Nhiệm vụ/sự vụ · Người quản lý · Giấy tờ · Trạng thái · Thao tác.
Bộ lọc trạng thái: Chưa onboard · Đang onboard · Kiểm tra · Bổ sung · Hoàn thành; và lọc
**đã liên kết / chưa liên kết với HRM**.

### Base VSS (bảo hiểm xã hội) — **chưa có số liệu**

Thanh trên: *(đóng)* · Nhân sự · Lịch sử hoạt động · Thiết lập.
Báo cáo BHXH năm 2026: Tổng đã đóng **0** · Tổng chưa đóng **0** · Số lao động tham gia đóng BHXH **0** ·
Tổng đóng gần đây **0**. Có biểu đồ "Tổng phải đóng qua thời gian" (rỗng) và
"Số lao động tham gia đóng BHXH & tổng số nhân sự" (chỉ đường tổng nhân sự lấy từ HRM).

### Base PIT (thuế TNCN) — **chưa có số liệu**

Thanh trên: Kê khai · Quyết toán · Nhân sự thời vụ · Thiết lập.
Báo cáo thuế TNCN năm 2026: mọi chỉ số **0**, số lao động đóng thuế TNCN **0**.

---

## 5. Việc nên làm sau khảo sát này

1. **Thêm mục §4 cho Process vào `automation.md`** — 6 mục P1–P6 ở trên, P1 mức Cao.
   Hiện `BASE-LARK-CON-THIEU.md` chỉ ghi T2/T3 "Một phần" dựa trên đặc tả Lark, chưa dựa trên Base thật.
2. **Hạ ưu tiên `onboarding`** — 68 chức năng cho một ứng dụng cơ quan chưa dùng ngày nào.
3. **Giữ VSS/PIT ở mức tối thiểu** — chưa có số liệu thật, chưa cần đua tính năng.
4. **Đối chiếu lại `hrm.md`** với 5 mục nêu ở phần HRM, nhất là khung nhìn tự thêm.

### Đã làm, 28/12/2026 (sau đợt gộp 6 gói)

| # | Kết quả |
|---|---|
| 1 | **Xong.** `automation.md` §4 có mục "Khảo sát trực tiếp Base Process" với bảng P1–P6. Đồng thời đã có bản vẽ `mockups/automation-builder.html`, `automation-runs.html`, `automation-steps.html` và đặc tả `docs/lark/automation-flow-builder.md`. Đối chiếu mã cho thấy **P5 và P6 đã có sẵn** (hành động `webhook` ký HMAC-SHA256; sự kiện `task.created` / `task.done`), nên chỉ còn P1–P4 |
| 2 | **Xong.** `onboarding.md` §5 có ghi chú hạ ưu tiên, nêu rõ Base Onboard chưa dựng quy trình nào |
| 3 | **Xong, không phải làm gì.** Hệ thống không có phân hệ bảo hiểm xã hội hay thuế thu nhập cá nhân; không mở việc mới cho hai mục này |
| 4 | **Xong.** `hrm.md` §4 ghi 4 khung nhìn chưa có (Phát triển sự nghiệp, Tài sản trí tuệ, Cột mốc, Bảng xếp hạng); "Bàn giao nghiệp vụ" đã có sẵn trong bảng. Riêng **Bảng xếp hạng** để HCTH quyết, vì xếp hạng cán bộ công khai là việc nhạy cảm ở cơ quan nhà nước |

