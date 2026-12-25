# Đối chiếu tính năng Base.vn ↔ CloneBase (nhóm B-work)

Phạm vi: 6 module **tasks, requests, workflow, automation, goals, kpi**.

- **Nguồn tính năng Base**: `base-assistant/references/INDEX.md` (ánh xạ: tasks→Base Wework; requests→Base Request; workflow→Base Workflow; automation→Base Workflow/Process + API-Webhook; goals→Base Goal; kpi→Base Review).
- **Node**: `server/modules/<m>/` (route `r.get/post/put/delete`).
- **Rust**: `platform-rust/crates/platform-web/src/<m>.rs` (+ thư mục con). Route gọi `proxy_handler` / rơi fallback = **Proxy-Node** (chưa native). Mọi route Node không có route Rust tương ứng đều rơi fallback → proxy Node.

Ký hiệu: Node = **Có** / **Một phần** / **Thiếu**; Rust = **Có** (native) / **Proxy** (nhờ Node) / **Thiếu**.

---

## tasks (Base Wework)

| Nhóm | Tính năng (Base) | Node | Rust | Ghi chú |
|---|---|---|---|---|
| Dự án/Phòng ban | Tạo/sửa/xóa dự án & phòng ban, đóng/mở, nhân bản, dự án mẫu (template), phân loại | Có | Có | `/projects` + `clone` + `save-template` + `templates/{tid}/instantiate` native |
| Công việc | Tạo/sửa/xóa, giao nhiều người, bắt đầu/nộp/duyệt/trả/mở lại/hủy, di chuyển nhóm, nhân bản | Có | Có | Đủ vòng đời `{id}/start,submit,approve,return,reopen,cancel,move,clone` native |
| Công việc con & phụ thuộc | Subtask, công việc phụ thuộc (deps), Gantt | Có | Có | `/deps`, `/export/gantt` native |
| Checklist / Nhãn / Trường TC | Checklist, labels/tags, custom fields, cờ (flags) | Có | Có | `checklist`, `labels`, `fields`, `flags` native |
| Nhóm/Section/Folder/Milestone | Nhóm công việc, section, folder tài liệu, cột mốc | Có | Có | native |
| Công việc lặp lại | Recurring task + run/toggle | Có | Có | `/recurring*` native |
| Gia hạn deadline | Xin gia hạn + duyệt (extensions) | Có | Có | `/extensions` + `/decide` native |
| Nhập/Xuất Excel | Import (+preview+template), export, hours-report | Có | Có | native |
| Báo cáo / Dashboard | Report hệ thống, overview, progress, counts, matrix, team | Có | Có | `/report`, `/matrix`, `/projects/{id}/overview` native |
| Chế độ xem (Views) | Lưu & nhân bản view | Có | Có | `/views` native |
| Review trước hoàn thành | Đánh giá công việc (review) trước khi done | Một phần | Một phần | Có `approve/return` làm luồng duyệt; chưa có review-rating riêng như Base |
| Tích hợp Google Calendar / nhắc việc email | Đồng bộ GCal, reminders | Thiếu | Thiếu | Base có; CloneBase chưa làm |

**Hoàn thiện Rust ước lượng: ~95%** — thiếu chính: review-rating tách riêng, đồng bộ Google Calendar, email reminder gốc Base. Không route nào của tasks còn proxy → phần native rất đầy đủ so với Node.

---

## requests (Base Request)

| Nhóm | Tính năng (Base) | Node | Rust | Ghi chú |
|---|---|---|---|---|
| Đề xuất (CRUD) | Tạo/sửa/xóa/nhân bản đề xuất, đánh dấu (star) | Có | Có | `{id}` CRUD + `star` native |
| Luồng duyệt | Submit/duyệt/từ chối/trả/hoàn trả, chuyển tiếp, chuyển bước, thêm người duyệt, duyệt hàng loạt, vô hiệu hóa | Có | Có | `submit,approve,reject,return,forward,transfer-step,add-approvers,bulk-approve,invalidate` native |
| Nhóm đề xuất (types) | Tạo/sửa/xóa nhóm, trường TC, bộ đếm mã, phân loại | Có | Có | `/types` CRUD native |
| Thay người duyệt | Replace-approver (+preview), ủy quyền | Có | Có | native |
| SLA | Cài SLA người duyệt, check SLA, báo cáo SLA | Có | Có | `/sla/check`, `/report/sla` native |
| Người theo dõi | Follow/unfollow, set followers hàng loạt | Có | Có | native |
| Nhãn | Labels CRUD + gán | Có | Có | native |
| Liên kết / chuyển tiếp nội dung | Links giữa đề xuất, chuyển tiếp nội dung | Có | Có | `/links` native |
| Chuyển đổi (convert) | Convert đề xuất → app khác (+preview) | Có | Có | native |
| Tạo nhóm từ mẫu Base | `types/load-base` (Base Template) | Có | **Proxy** | rơi proxy_handler |
| Mẫu in / in QR | Print-templates CRUD + sample, in đề xuất, in QR | Có | **Proxy** | `print-templates*`, `{id}/print/{pid}` proxy |
| Ký số (eSign) | Trình ký / ký số Base Sign | Có | **Proxy** (một phần) | `{id}/esign` proxy; chỉ `sign-approve` native |
| Tạo công việc từ đề xuất | `{id}/tasks` (liên kết Wework) | Có | **Proxy** | proxy |
| Base Table custom field | `table-options`, `table-parse` (From Base Table) | Có | **Proxy** | proxy |
| Xuất Excel nhóm / meta / flow-preview | export-group, meta, flow-preview | Có | **Proxy** | proxy |
| File lock | Khóa file đính kèm | Có | Có | native |

**Hoàn thiện Rust ước lượng: ~75%** — thiếu chính (đang proxy Node): mẫu in & in QR, ký số eSign, tạo công việc từ đề xuất, Base Table custom field, tạo nhóm từ mẫu Base, export-group/meta/flow-preview.

---

## workflow (Base Workflow)

| Nhóm | Tính năng (Base) | Node | Rust | Ghi chú |
|---|---|---|---|---|
| Quy trình (templates) | Tạo/sửa/xóa quy trình, giai đoạn, danh sách công việc mặc định | Có | Có | `/templates` CRUD native |
| Nhiệm vụ (jobs) – vòng đời | Tạo nhiệm vụ, chuyển tiếp giai đoạn, hoàn thành, thất bại, kéo ngược, hủy, giao lại | Có | Có | `jobs` + `forward/complete/fail/back/cancel/reassign` native |
| Sửa nhiệm vụ | `jobs/{id}` PUT (chỉnh sửa) | Có | Có | GET + PUT native |
| Tra cứu / thao tác hàng loạt | `jobs/lookup`, `jobs/bulk` | Có | Có | native |
| Tạo quy trình từ mẫu Base | `templates/seed-base` | Có | Có | native |
| Checklist trong nhiệm vụ | checklist CRUD | Có | Có | `jobs/{id}/checklist(/{cid})` native |
| Công việc & liên kết | `jobs/{id}/tasks` (Wework), `link-request` (Request) | Có | Có | native |
| Ký số / trình ký | `esign`, `sign-forward`, files/lock | Có | Có | `jobs/{id}/{esign,sign-forward,files/{fid}/lock}` native |
| Lưu trữ / auto-archive | `jobs/{id}/archive`, `templates/{tid}/archive`, `auto-archive`, `status` | Có | Có | native |
| Nhãn (tags) & người theo dõi | `tags`, `followers`, `/tags` list | Có | Có | native |
| Mẫu in / in QR | print-templates CRUD + sample | Có | **Một phần** | GET list/sample + PUT/DELETE native; **`POST .../print-templates` → Proxy** (đọc .docx tải lên) |
| Nhập Excel | import (+preview), table-parse | Có | Có | native |
| Báo cáo / thống kê | `counts`, `meta`, `stats/handlers`, `templates/{tid}/report`, `/stats`, `visits-export`, table-options | Có | Có | native |

> **⚠️ CẬP NHẬT 25/12/2026 (WAVE 8.4 — NV-20):** workflow **native 43/44 tuyến** (checker
> `kiem-tuyen-gateway.mjs`: rơi Node 1). Tuyến proxy DUY NHẤT còn lại là
> `POST /api/workflow/templates/{id}/print-templates` (cần đọc tệp .docx tải lên ở Node). Các dòng
> "Proxy" cũ (sửa nhiệm vụ, checklist, ký số, lưu trữ, tags/followers, nhập Excel, báo cáo…) đã
> **lạc hậu** — nay native. Nguồn chuẩn: `CON-ROI-XUONG-NODE.md`.

**Hoàn thiện Rust ước lượng: ~98%** — toàn bộ vòng đời quy trình/nhiệm vụ + checklist + ký số + liên
kết + tags/followers + nhập Excel + báo cáo đã native; chỉ còn **thêm mẫu in** (`POST .../print-templates`) giữ Node.

---

## automation (Base Workflow/Process + API-Webhook)

| Nhóm | Tính năng (Base) | Node | Rust | Ghi chú |
|---|---|---|---|---|
| Quy tắc tự động (rules) | Tạo/sửa/xóa/nhân bản/bật-tắt rule | Có | Có | `/rules` CRUD + `duplicate` + `toggle` native |
| Trigger sự kiện | task.created/status/done, request.created/approved/rejected/returned, workflow.created/stage/done/failed, esign.completed, meeting.created, timeoff.approved | Có | Có | catalog sự kiện liên-app (thay cho webhook A→B của Base) |
| Hành động | create_task (chuyển tiếp nhiệm vụ), notify/chat (chatbot Message), webhook (bắn dữ liệu ra ngoài) | Có | Có | tương ứng Process auto-forward + Webhook → Message |
| Chạy thử / test | `/test`, `rules/{id}/test`, `/sample` | Có | Có | native |
| Lịch sử chạy (runs) | Danh sách runs, chi tiết, retry khi lỗi | Có | Có | `/runs*` + `retry` native |
| Secret webhook | `rules/{id}/secret` | Có | Có | native |
| Meta / templates | `/meta`, `/templates` (mẫu kịch bản) | Có | Có | native |
| Catalog webhook liên-app phong phú (E-hiring→Onboard/Request/Wework, HRM, Reward…) | nhiều kịch bản webhook dựng sẵn của Base | Một phần | Một phần | CloneBase là engine rule chung, chưa dựng đủ bộ kịch bản liên-app như Base |

**Hoàn thiện Rust ước lượng: ~90%** — module đã port native toàn bộ route. Khác biệt chính so với Base: Base cung cấp bộ **kịch bản webhook liên-app dựng sẵn** rất rộng (29 bài API-Webhook) còn CloneBase là engine trigger→action tổng quát; danh mục nguồn/đích liên-app còn hẹp hơn Base.

---

## goals (Base Goal)

| Nhóm | Tính năng (Base) | Node | Rust | Ghi chú |
|---|---|---|---|---|
| Chu kỳ (periods) | Tạo/sửa/xóa chu kỳ, đổi trạng thái | Có | Có | `/periods` CRUD + `status` native |
| Khóa/mở khóa cây mục tiêu | `periods/{pid}/lock` | Có | **Proxy** | rơi fallback → proxy |
| Mục tiêu (goals) | Tạo/sửa/xóa mục tiêu các cấp | Có | Có | `/goals` CRUD native |
| Kết quả then chốt (KR) | Tạo/sửa/xóa KR | Có | Có | `/krs` CRUD native |
| Checkin | Checkin mục tiêu & checkin KR (thủ công) | Có | Có | `{id}/checkins`, `krs/{kid}/checkins` native |
| Checkin tự động (webhook) | Bắn dữ liệu từ Work+ về Goal | Một phần | Một phần | qua module automation/webhook, không có route Goal riêng |
| Tạo công việc từ KR | `krs/{kid}/tasks` (liên kết Wework) | Có | **Proxy** | proxy |
| Đánh giá mục tiêu | `{gid}/review` | Có | **Proxy** | proxy |
| Phân quyền xem (viewers) | `{gid}/viewers` | Có | **Proxy** | proxy |
| Bảng xếp hạng (scoreboard) | `/scoreboard` | Có | **Proxy** | proxy (khai báo trong main.rs) |
| Nhập/Xuất Excel | `/export`, `/import` (+template) | Có | **Proxy** | proxy (khai báo trong main.rs) |
| Metric & công thức | Thiết lập metric, nhóm metric, công thức metric | Một phần | **Proxy** | cấu hình qua `ext/config` → proxy |
| Liên kết chéo mục tiêu | Liên kết/gỡ liên kết mục tiêu | Thiếu | Thiếu | chưa thấy route riêng |

**Hoàn thiện Rust ước lượng: ~60%** — native: chu kỳ, mục tiêu, KR, checkin thủ công. Thiếu chính (proxy Node): scoreboard, nhập/xuất Excel, tạo việc từ KR, đánh giá mục tiêu, phân quyền xem, khóa cây mục tiêu, cấu hình metric (ext/config).

---

## kpi (Base Review — áp dụng quy chế KPI nội bộ BQLDA)

> Ghi chú: module KPI của CloneBase là hệ đánh giá theo **quy chế nội bộ** (tiêu chí/vi phạm/sản phẩm/quý/năm), KHÔNG phải bản sao 1:1 của Base Review. Một số tính năng "builder" của Base Review (survey, graph/đồ thị, performance model, nhóm index tổng quát) được thay bằng mô hình cố định theo quy chế.

| Nhóm | Tính năng (Base) | Node | Rust | Ghi chú |
|---|---|---|---|---|
| Chu kỳ đánh giá (periods) | Tạo/sửa/xóa chu kỳ, khóa/mở khóa, đồng bộ người dùng | Có | Có | `/periods` CRUD + `lock/unlock/sync-users` native |
| Hồ sơ đánh giá (evaluations) | Chấm điểm (scores), nộp, duyệt, trả, chuyển tiếp, thu hồi, xóa | Có | Có | `/evaluations/{id}` + `scores/submit/approve/return/forward/revoke` native |
| Tiêu chí / chỉ số | Cách tạo chỉ số, chủ đề, mẫu đánh giá (criteria) | Có | Có | phục vụ qua meta/scores native (criteria.js ↔ kpi) |
| Khiếu nại (appeals) | Tạo & phản hồi khiếu nại | Có | Có | `evaluations/{id}/appeals`, `appeals/{aid}/respond` native |
| Duyệt hàng loạt | bulk-approve | Có | Có | native |
| Vi phạm (violations) | Danh mục, báo cáo, xác nhận, xuất PL2, đồng bộ, form-of | Có | Có | `/violations*` native toàn bộ |
| Sản phẩm/đầu việc (products) | Catalog + sheets, items, submit/confirm/reopen, import-tasks | Có | Có (gần đủ) | chỉ `products/catalog/import` còn **Proxy** |
| KPI quý (quarter) | Chốt/duyệt/mở lại, xuất, khiếu nại kết quả | Có | Có | `/quarter*` native |
| KPI năm (annual) | Generate, tự đánh giá, review, duyệt/trả/thu hồi, recompute, xuất, bulk | Có | Có | `/annual*` native |
| Ma trận (matrix) | Matrix + history + potential | Có | Có | native |
| Peer review | `/peer/{periodId}`, chấm peer | Có | Có | native |
| So sánh / Home / nhắc nhở | compare, home, reminders/run | Có | Có | native |
| Base Review builder (survey, graph, model, nhóm index chung) | Surveys, đồ thị, performance model, nhóm index | Thiếu | Thiếu | thay bằng mô hình quy chế cố định |

**Hoàn thiện Rust ước lượng: ~98%** — gần như port native toàn bộ (chỉ `products/catalog/import` proxy). "Thiếu" so với Base Review là các tính năng builder tổng quát (survey/graph/model) vốn không nằm trong phạm vi quy chế KPI của CloneBase.

---

### Tổng hợp % hoàn thiện Rust (native so với Node hiện có)

| Module | % | Khoảng trống lớn nhất |
|---|---|---|
| tasks | ~95% | review-rating, Google Calendar, email reminder |
| requests | ~75% | mẫu in/QR, eSign, tạo việc từ ĐX, Base Table field, load-base |
| workflow | ~35% | sửa nhiệm vụ, checklist, link Request/Wework, eSign, lưu trữ, tags/followers, mẫu in, nhập Excel, báo cáo |
| automation | ~90% | bộ kịch bản webhook liên-app dựng sẵn còn hẹp |
| goals | ~60% | scoreboard, import/export, tạo việc từ KR, đánh giá, viewers, metric |
| kpi | ~98% | chỉ còn products/catalog/import; thiếu builder Base Review (ngoài phạm vi) |
