# Giao Antigravity — Thiết kế Trình dựng luồng cho phân hệ Tự động hóa

> Ngày giao: 28/12/2026. Worktree `D:\code banqlda\CloneBase-ag`, nhánh `design/antigravity-process`.
> **Vẫn KHÔNG sửa mã.** Chỉ bản vẽ (`mockups/`) và đặc tả (`docs/lark/`). Lý do ở mục 4.

## 1. Bối cảnh — vì sao có việc này

Ngày 28/12 đã khảo sát trực tiếp 5 ứng dụng Base mà đợt khảo sát 07/12 chưa xem được
(xem **`docs/07-KHAO-SAT-BO-SUNG-5-UNG-DUNG.md`**, đọc trước khi làm). Kết quả: **Base Process**
là lỗ hổng lớn nhất — **36 người dùng, 13 quy trình đang chạy**, gồm những việc lõi của cơ quan
(dự toán tổng bồi thường, giải ngân vốn, phân bổ dự toán, trình ký văn bản, thanh toán hợp đồng).

Phân hệ `automation` của hệ thống đã có gần đủ phần máy chủ (12 sự kiện liên ứng dụng, webhook đến
có khóa bí mật, luật, lần chạy, mẫu dựng sẵn, chạy theo lịch). **Cái thiếu là phần nhìn thấy được:**
hiện `automation` là biểu mẫu "sự kiện → hành động" (`RuleEditor.vue`, `ActionEditor.vue`),
chưa có sơ đồ nối khối, chưa có màn theo dõi luồng và bước.

Việc của đợt này là **thiết kế** phần đó, để phiên viết mã sau này có bản vẽ mà làm.

## 2. Bốn sản phẩm cần giao

### 2.1. `platform-rust/mockups/automation-builder.html` — Trình dựng luồng (mức Cao)

Khung vẽ nối khối. Phải thể hiện được:

- Khung vẽ có lưới, thu phóng, nút vừa màn hình; thanh bên trái là **kho khối** kéo thả vào.
- Khối nguồn theo **12 sự kiện đã có thật ở máy chủ** — đây là danh sách đúng, đừng thêm bớt:
  `request.created` · `request.approved` · `request.rejected` ·
  `workflow.created` · `workflow.done` · `workflow.failed` ·
  `task.created` · `task.done` · `esign.completed` · `meeting.created` ·
  `timeoff.approved` · `automation.failed`
- Khối **Webhook đến** (đã có thật: `POST /api/public/automation/hooks/{id}` kèm khóa bí mật).
- Mỗi khối có **cổng ra** vẽ rõ, nối dây sang cổng vào của khối sau.
- Công tắc **bật / tắt** từng luồng, nút **Lưu lại**, nút **Chạy thử**
  (máy chủ đã có `/api/automation/rules/{id}/test` và `/toggle`).
- Trạng thái rỗng: chưa có khối nào thì hướng dẫn kéo khối đầu tiên vào.

### 2.2. `platform-rust/mockups/automation-runs.html` — Theo dõi luồng (mức Vừa)

Ba thẻ: **Đang chạy** · **Thất bại** · **Đang có hiệu lực**. Lọc theo luồng và theo trạng thái.
Mỗi dòng cho biết việc nào đã kích hoạt nó, luồng nào đang chạy, trạng thái, thời điểm.
Màn hiện tại (`RunsList.vue`, `RunDrawer.vue`) mới có danh sách chung — bản vẽ cần tách
**thẻ Thất bại** riêng, vì đó là thứ người quản trị mở hằng ngày.

### 2.3. `platform-rust/mockups/automation-steps.html` — Theo dõi từng bước (mức Vừa)

Mức chi tiết hơn 2.2: từng bước của từng lượt chạy, trạng thái mỗi bước, lọc theo luồng và trạng thái.
Bấm một bước mở được dữ liệu vào / ra của bước đó.

### 2.4. `platform-rust/docs/lark/automation-flow-builder.md` — đặc tả

Theo khuôn các tệp khác trong `docs/lark/`: bối cảnh, mô hình dữ liệu đề nghị, hợp đồng API,
các trạng thái, và **mục "Cần máy chủ làm gì thêm"**. Trong đó nêu rõ 6 mục đã ghi ở
`07-KHAO-SAT-BO-SUNG-5-UNG-DUNG.md` mục 3:

| # | Việc |
|---|---|
| P1 | Trình dựng luồng dạng đồ thị khối (chính là 2.1) |
| P2 | Thiếu sự kiện "chuyển tiếp việc" (`workflow.forwarded`) |
| P3 | Màn luồng thất bại riêng, lọc theo luồng / trạng thái |
| P4 | Màn từng bước thực thi |
| P5 | Gửi dữ liệu ra hệ thống ngoài — kiểm lại danh sách hành động của luật xem đã có chưa |
| P6 | Khối Công việc làm nguồn kích hoạt — đối chiếu `task.created` / `task.done` đã đủ chưa |

**Đừng tự quyết P5 và P6** — đọc mã trong `crates/platform-web/src/automation*` rồi ghi kết luận
"đã có" hay "chưa có", kèm tên tệp và dòng. Đó là việc đối chiếu, không phải việc đoán.

## 3. Ba vùng cấm tuyệt đối

### 3.1. Không chép Base

Đã khảo sát Base Process nên biết nó làm gì — **chỉ lấy ý tưởng chức năng**. Không chép bố cục,
không chép màu, không chép biểu tượng, không dùng tên khối của họ (`requestApproved`, `jobDone`…)
làm nhãn hiển thị — nhãn phải là tiếng Việt của hệ thống này ("Đề xuất được duyệt", "Việc hoàn thành").
Bản vẽ phải theo **`platform-rust/DESIGN.md`** và **`platform-rust/mockups/00-design-system.html`**,
trông như phần còn lại của hệ thống, không trông như Base.

### 3.2. Không sửa mã, không chạm dữ liệu

Chỉ được ghi vào `platform-rust/mockups/**` và `platform-rust/docs/lark/**`.
Không sửa `crates/**`, `web/src/**`, `migrations/**`, `scripts/**`.
Không mở `.env`, `data/`, `data-demo/`; không chạm `auth`, `rbac`.

Được **đọc** `web/src/views/automation/**` và `crates/platform-web/src/automation*` để biết
hiện có gì — đọc thôi, không sửa.

### 3.3. Năm phân hệ không được mở

`hrm` · `payroll` · `citizen` · `gpmb` · `ipm` (`CLAUDE.md` §4). Phân hệ `automation` không
chứa dữ liệu cá nhân nên làm được; nếu ví dụ trong bản vẽ cần tên người thì đặt tên giả
("Nguyễn Văn A", "Phòng Kỹ thuật").

## 4. Vì sao vẫn không sửa mã

Sáu phiên `base-lark/w2` … `w7` đang chạy tại máy và chia nhau cả 29 phân hệ, trong đó
**w7 giữ phân hệ `automation`**. Antigravity mà sửa mã `automation` lúc này là xung đột thẳng
với w7. Bản vẽ và đặc tả thì không đụng ai, và là thứ w7 (hoặc phiên sau) cần để làm P1.

## 5. Xong thì làm gì

Mỗi sản phẩm một commit, push ngay vào nhánh `design/antigravity-process`.
Không `checkout` nhánh khác, không đụng `main`, không xóa worktree nào.
Không đẩy NotebookLM.
