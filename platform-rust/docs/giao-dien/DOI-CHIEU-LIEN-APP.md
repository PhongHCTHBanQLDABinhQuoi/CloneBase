# Đối chiếu nối liên-app: Base webhook ↔ CloneBase automation

Đo 29/12/2026. Base từ `api-webhook.md` (tài liệu chính thức, 198 KB).
CloneBase từ `automation.rs` (1.704 dòng + 5 module con). Mỗi dòng dẫn nguồn.

Đây là phần tôi nói **"chưa đo một chữ nào"** sáng nay.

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
| **Request→Workflow** | ❌ | không có hành động tạo phiếu quy trình |
| **Wework→Workflow** | ❌ | nt |
| **Workflow→Request** | ❌ | không có hành động tạo đề xuất |
| **Wework→Request** | ❌ | nt |
| **Request→Request** | ❌ | nt |
| Request→HRM (hợp đồng lao động) | ❌ | không có hành động ghi vào HRM |
| Request→HRM (phát triển sự nghiệp) | ❌ | nt |
| Wework→Onboard | ❌ | không có đích Onboard |
| E-hiring→Onboard / Request / Wework / Workflow | ❌ | `recruit` CÓ module nhưng **không phát sự kiện automation nào** — không có `recruit.*` trong danh sách sự kiện |
| Work+→Goal (checkin tự động) | ❌ | không có hành động checkin mục tiêu |

**4 trên 17.** Thêm đúng **hai hành động** — tạo phiếu quy trình, tạo đề xuất — thì phủ
thêm 5 cặp nữa, thành 9/17. Đây là việc nhỏ so với giá trị: nó biến automation từ "giao
việc" thành "nối các phân hệ".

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

- [ ] Hai hành động `create_workflow_job` và `create_request` — phủ thêm 5 cặp
- [ ] Cho `recruit` phát sự kiện automation
- [ ] Đối chiếu cú pháp thay biến với ba nhóm trường của Base
- [ ] Request, Office, HRM, Table API
