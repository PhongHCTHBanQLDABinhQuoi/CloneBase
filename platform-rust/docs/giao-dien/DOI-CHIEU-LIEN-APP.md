# Đối chiếu nối liên-app: Base webhook ↔ CloneBase automation

Đo 29/12/2026. Base từ `api-webhook.md` (tài liệu chính thức, 198 KB).
CloneBase từ `automation.rs` (1.704 dòng + 5 module con). Mỗi dòng dẫn nguồn.

Đây là phần tôi nói **"chưa đo một chữ nào"** sáng nay.

> **Cập nhật 29/12/2026 (chiều):** đã VÁ đúng hai hành động thiếu — `create_workflow_job` và
> `create_request`. Độ phủ **4/17 → 9/17**. Chi tiết ở §"Đã vá" bên dưới.

## Hai cách làm khác nhau — và khác vì buộc phải khác

**Base:** các app là **sản phẩm riêng, tên miền riêng** (`workflow.{{domain}}`,
`request.{{domain}}`…). Muốn nối thì phải **webhook ra ngoài**, trỏ vào API công khai của
app đích. Tài liệu hướng dẫn **từng cặp một**, 17 cặp.

**CloneBase:** một hệ thống duy nhất. Nối bằng **động cơ quy tắc nội bộ** — sự kiện ×
hành động, không cần webhook ra ngoài.

CloneBase không "thiếu webhook". Base cần webhook vì app nó rời nhau; ta thì không.
**Nhưng phải đối chiếu ĐỘ PHỦ**: 17 cặp kia làm được việc gì mà ta không?

## CloneBase: 19 sự kiện + 10 theo lịch, × 6 hành động

Sự kiện (`automation.rs:51`): `task.created` `task.status` `task.done` ·
`request.created` `request.approved` `request.rejected` `request.returned` ·
`workflow.created` `workflow.stage` `workflow.done` `workflow.failed` ·
`docs.incoming.created` `docs.outgoing.issued` · `esign.completed` · `timeoff.approved` ·
`meeting.created` · `citizen.petition.created` · `gpmb.case.updated` ·
`tables.record.created`

Theo lịch (`automation/schedule.rs`): `schedule.daily` `weekly` `monthly`
`date_reminder` · `on.task_overdue` `on.request_overdue` `on.leave_created`
`on.booking_created` `on.asset_assigned` `on.webhook`

Hành động (`automation.rs:107`): `create_task` · `notify` · `workflow` · `create_record` ·
`chat` · `webhook` (ký HMAC-SHA256)

## KHÁC BIỆT THẬT: thiếu hai hành động TẠO

`WF_OPS` (`automation.rs:45`) = `["advance", "rollback", "fail", "complete"]`.

Hành động `workflow` chỉ tác động phiếu **ĐÃ CÓ**. **Không tạo được phiếu quy trình mới.**

Và `grep create_request|create_job|create_workflow` → 5 kết quả, kiểm từng cái thì **cả 5
đều là chuyện khác** (`recruit/plan.rs` phiếu tuyển dụng, `timeoff/req.rs` đơn nghỉ), không
phải hành động automation. **Không tạo được đề xuất.**

### Độ phủ 17 cặp của Base

| Cặp Base | CloneBase | Vì sao |
|---|---|---|
| Request→Wework | ✅ | `request.approved` → `create_task` |
| Wework→Wework | ✅ | `task.done` → `create_task` |
| Workflow→Wework | ✅ | `workflow.done` → `create_task` |
| Meeting→Wework | ✅ | `meeting.created` → `create_task` |
| **Request→Workflow** | ✅ | `request.approved` → `create_workflow_job` |
| **Wework→Workflow** | ✅ | `task.done` → `create_workflow_job` |
| **Workflow→Request** | ✅ | `workflow.done` → `create_request` |
| **Wework→Request** | ✅ | `task.done` → `create_request` |
| **Request→Request** | ✅ | `request.approved` → `create_request` |
| Request→HRM (hợp đồng lao động) | ⏸️ | **KHÔNG LÀM — có lý do nghiệp vụ:** ở cơ quan nhà nước, hồ sơ nhân sự (hệ số lương, ngạch, chức vụ, hợp đồng) chỉ đổi khi có **quyết định**, không đổi theo một luật tự động. Một luật đặt sai là sai lương của một người, và người đó không biết vì sao. Nơi duy nhất ghi HRM tự động là lúc **tiếp nhận người trúng tuyển** (`recruit/campaign.rs:1815`) — vì ở đó đã có quyết định tiếp nhận làm căn cứ. |
| Request→HRM (phát triển sự nghiệp) | ⏸️ | **KHÔNG LÀM** — như trên. Quá trình công tác, đào tạo, khen thưởng ghi vào HRM qua màn hình HRM có người chịu trách nhiệm, không qua luật tự động. |
| Wework→Onboard | ⏸️ | **KHÔNG LÀM — có lý do:** quy trình tiếp nhận được mở tự động từ *tuyển dụng* (`onboarding::start_for_hire` chạy ngay khi tiếp nhận người trúng tuyển), là lúc duy nhất nó có nghĩa. Mở quy trình tiếp nhận từ một công việc bất kỳ chỉ tạo hồ sơ tiếp nhận rác. |
| E-hiring→Onboard / Request / Wework / Workflow | ✅ | **ĐÃ XONG 02/01/2027** — quy trình tiếp nhận tự mở khi tiếp nhận người trúng tuyển (`recruit/campaign.rs:1843 start_for_hire`, đồng thời lập hồ sơ HRM), và `recruit.hired` nay CHỌN ĐƯỢC làm điều kiện luật tự động hóa nên còn giao được việc, tạo phiếu, gửi thông báo. Ghi chú cũ đúng phần “không có `recruit.*` trong danh sách sự kiện |
| Work+→Goal (checkin tự động) | ✅ | **ĐÃ CÓ** — hành động `goal_checkin` “Check-in kết quả then chốt của Mục tiêu” (`automation.rs` ACTIONS). *Đo lại 02/01/2027, ghi chú cũ SAI.* |

**9 trên 17** (trước khi vá: 4/17). Tám cặp còn thiếu đều vì **thiếu ĐÍCH**, không phải
thiếu hành động tạo: HRM (hợp đồng, phát triển sự nghiệp), Onboard, checkin Goal, và
`recruit` chưa phát sự kiện automation nào.

## Đã vá: hai hành động TẠO (29/12/2026)

`ACTIONS` (`automation.rs:107`) nay **8 hành động**: thêm `create_workflow_job`
("Tạo phiếu quy trình") và `create_request` ("Tạo đề xuất").

| | `create_workflow_job` | `create_request` |
|---|---|---|
| Cấu hình | `template_id`, `title`, `description`, `values[]`, `assignee`, `followers[]`, `urgent` | `type_id`, `title`, `values[]`, `followers[]`, `urgent`, `send` |
| Thay biến | tiêu đề, nội dung, từng giá trị trong `values` (`{{truong}}`, `{{obj.truong}}`, `\|name`, `\|date`) | tiêu đề, từng giá trị trong `values` |
| Đường kiểm quyền | `workflow::create_job_for_automation` → `engine::can_create` (per-object), rồi ĐÚNG `engine::create` của tuyến người dùng | `requests::flow::create_for_automation` → `can_use_type` (per-object), rồi lưu nháp + `flow::submit` như `http_req::create` |
| Lúc LƯU luật | kiểm quy trình còn hoạt động + người lưu luật tự tạo được phiếu theo quy trình đó | kiểm loại đề xuất còn hoạt động + người lưu luật thuộc phạm vi của loại |
| Kiểm `values` | mã trường phải có trong biểu mẫu; kiểu `formula/title/file/files/users/table` bị từ chối (cần dữ liệu có cấu trúc) | như bên cạnh |
| Chạy dưới danh nghĩa | NGƯỜI LƯU LUẬT (`run_as`), y như các hành động cũ | nt |

Hai điểm cố ý giữ nguyên nếp cũ của `automation`:

- **Không phát sự kiện ra ngoài** từ hành động: qua cầu nối sang Node sẽ mất chuỗi luật đang
  chạy ⇒ mất chống vòng lặp (`MAX_DEPTH`). Giống `create_task` hôm nay.
- `send: false` thì chỉ **lưu nháp** đề xuất; mặc định là **gửi luôn** vào vòng duyệt. Gửi lỗi
  (vd. không xác định được người duyệt) thì bản nháp bị bỏ, không để lại nháp mồ côi.

Kiểm: `tests/contract/automation/test-noi-app.js` (bộ `automation` 88 đạt / 0 lỗi qua cổng
Rust); `workflow` 165/0; `requests` 120/0. Bản Node chưa có hai hành động này nên tệp kiểm tự
bỏ qua khi `/automation/meta` không khai báo chúng.

**Còn treo:** giao diện `web/` chưa có ô chọn quy trình / loại đề xuất cho hai hành động mới
(API đã nhận; `/automation/meta` chưa trả sẵn danh sách để UI dựng ô chọn).

## Chỗ CloneBase ĐI TRƯỚC Base

Base không có các phân hệ này nên cũng không có cặp nào cho chúng. CloneBase phát sẵn sự
kiện: `docs.incoming.created` · `docs.outgoing.issued` · `esign.completed` ·
`citizen.petition.created` · `gpmb.case.updated`

Văn bản đến/đi, ký số, tiếp công dân, bồi thường GPMB — nghiệp vụ cơ quan nhà nước, Base
không đụng tới.

Và 10 kích hoạt **theo lịch** (`schedule.*`): webhook của Base không làm được, Base phải
dùng cơ chế khác.

## Ba trường hợp ánh xạ dữ liệu mà Base nhắc ở MỌI cặp

1. Trường hệ thống
2. Nhóm người liên quan (`username`, `creator_username`…)
3. **Trường tuỳ chỉnh (Customfields)** — luôn tách riêng, quy ước `custom_{input_key}`,
   datetime tách `-date` + `-time` (xem `DOI-CHIEU-API-WORKFLOW.md`)

CloneBase có `self.render(&gs("title"), scope, 500)` — thay biến vào mẫu. **Chưa đối chiếu**
cú pháp biến của CloneBase với ba nhóm này. Để lần sau, **không đoán**.

## Việc tiếp

- [x] Hai hành động `create_workflow_job` và `create_request` — phủ thêm 5 cặp (xong 29/12/2026)
- [ ] Giao diện `web/` cho hai hành động mới (ô chọn quy trình / loại đề xuất + ô ánh xạ trường)
- [ ] Cho `recruit` phát sự kiện automation
- [ ] Đối chiếu cú pháp thay biến với ba nhóm trường của Base
- [ ] Request, Office, HRM, Table API
