# D24 · Bàn giao dựng Batch 3: `automation` & `workflow` (Non-PII)

> Tài liệu ánh xạ giao diện từ [`../../mockups/automation.html`](../../mockups/automation.html) và [`../../mockups/workflow.html`](../../mockups/workflow.html) sang danh sách route API dự kiến (đối chiếu từ `server/modules/automation/routes.js` & `server/modules/workflow/{index,extras}.js` cho Lane B sắp port sang Rust), kèm thành phần chuẩn (`DESIGN.md` §5.1) và biến CSS [`tokens.css`](tokens.css). **Tuyệt đối không áp dụng cho `hrm`, `payroll`, `citizen`, `gpmb`, `ipm` (PII).**

---

## Quy ước chung

- Nhúng [`tokens.css`](tokens.css) (`:root` + `[data-theme="dark"]`).
- Mọi lời gọi ghi dữ liệu gửi header `Content-Type: application/json`, `X-Requested-With: qtdh`, `credentials: 'same-origin'`.
- Đủ 6 trạng thái D1 (`main`, `form`, `empty`, `error` — đặc biệt `400` / `403` / `409`, `loading` `.skel`, `mobile <= 768px` với vùng chạm `>= 44px`).

---

## 1. Liên kết Tự động & Bot (`automation`)

- **Mockup & Đặc tả:** [`../../mockups/automation.html`](../../mockups/automation.html) · [`automation.md`](automation.md)
- **Tuyến HTTP tham chiếu (mount dự kiến `/api/automation/*`):**
  - *Danh mục & Mẫu:* `GET /api/automation/meta`, `GET /api/automation/templates`, `GET /api/automation/sample`.
  - *Quy tắc Khi–Nếu–Thì (`auto_rules`):* `GET|POST /api/automation/rules`, `GET|PUT|DELETE /api/automation/rules/{id}`, `POST /api/automation/rules/{id}/toggle`, `POST /api/automation/rules/{id}/duplicate`, `GET /api/automation/rules/{id}/secret` *(chú ý chỉ hiển thị/sao chép cho chủ sở hữu hợp lệ, không log ra nhật ký)*.
  - *Chạy thử & Nhật ký thực thi (`auto_runs`):* `POST /api/automation/test`, `POST /api/automation/rules/{id}/test`, `GET /api/automation/runs`, `GET /api/automation/runs/{runId}`, `POST /api/automation/runs/{runId}/retry`.
- **Thành phần UI chuẩn (`DESIGN.md` §5.1) & Token:**
  - `.flow-canvas`, `.flow-step` (`.cond` dùng `--warn-soft`/`--warn`, `.action` dùng `--accent-soft`/`--accent`), `.flow-connector`, `.var-chip` (chèn biến mẫu an toàn non-PII).
  - Bảng lịch sử chạy (`.table-wrap`) với nút *Thử lại* gọi `POST .../runs/{runId}/retry` khi bước lỗi.

---

## 2. Quy trình Nghiệp vụ (`workflow`)

- **Mockup & Đặc tả:** [`../../mockups/workflow.html`](../../mockups/workflow.html) · [`workflow.md`](workflow.md)
- **Tuyến HTTP tham chiếu (mount dự kiến `/api/workflow/*`):**
  - *Mẫu quy trình & Cấu hình bước (`wf_templates`, `wf_steps`):* `GET /api/workflow/meta`, `GET|POST /api/workflow/templates`, `POST /api/workflow/templates/seed-base`, `GET|PUT|DELETE /api/workflow/templates/{tid}`, `POST /api/workflow/templates/{tid}/status`, `GET /api/workflow/templates/{tid}/stats`, `POST /api/workflow/templates/{tid}/{archive,auto-archive}`, `POST /api/workflow/table-parse`, `GET /api/workflow/table-options`.
  - *Hồ sơ chạy quy trình (`wf_jobs`, `wf_visits`):* `GET|POST /api/workflow/jobs`, `GET /api/workflow/counts`, `GET /api/workflow/tags`, `GET /api/workflow/stats/handlers`, `GET /api/workflow/jobs/lookup`, `POST /api/workflow/jobs/bulk`, `GET|PUT /api/workflow/jobs/{id}`, `PUT /api/workflow/jobs/{id}/{followers,tags}`, `POST /api/workflow/jobs/{id}/archive`, `POST /api/workflow/jobs/{id}/tasks`.
  - *Checklist, Liên kết đề xuất, Ký & Khóa tệp:* `POST|PUT /api/workflow/jobs/{id}/checklist[/{cid}]`, `POST|DELETE /api/workflow/jobs/{id}/link-request[/{lid}]`, `POST /api/workflow/jobs/{id}/files/{fid}/lock`, `POST /api/workflow/jobs/{id}/{esign,sign-forward}`.
  - *Import & Mẫu in NĐ 30 (`wf_templates`):* `POST /api/workflow/import{/preview}`, `GET /api/workflow/templates/{tid}/{visits-export,report}`, `GET|POST /api/workflow/templates/{tid}/print-templates`, `GET /api/workflow/templates/{tid}/print-templates/sample`, `PUT|DELETE /api/workflow/print-templates/{pid}`, `GET /api/workflow/jobs/{id}/print/{pid}`.
- **Thành phần UI chuẩn (`DESIGN.md` §5.1) & Token:**
  - `.kanban-board` / `.kanban-col` / `.kanban-card` hiển thị phễu bước, `.timeline` theo dõi `wf_visits` (bao gồm nhãn khi bị kéo ngược `result = 'back'` -> `--warn-soft` kèm ghi chú bắt buộc).
  - Trạng thái khóa tệp khi gọi `/files/{fid}/lock` hoặc `/esign` hiển thị biểu tượng khóa từ `--accent` và vô hiệu hóa nút xóa.
