# Đặc tả thiết kế: Mục tiêu & Kết quả then chốt (Lark OKR)

> **Phân hệ:** `goals` (Mục tiêu Ban – Phòng – Cá nhân) · **Đích triển khai:** `platform-rust` (`mod-goals`)  
> **Trạng thái đối chiếu:** Kế thừa nền tảng `goals` đợt 2–3 (chu kỳ mục tiêu, KR tự tính từ `tasks`, check-in định kỳ, quyền riêng tư và bảng điểm mục tiêu).  
> **Ranh giới bảo mật:** Chỉ chứa mục tiêu công tác, chỉ tiêu dự án và kết quả then chốt cấp tổ chức/phòng/vai trò (non-PII). Không lộ mục tiêu riêng tư (`private`) cho người ngoài phạm vi chia sẻ, kể cả qua tìm kiếm toàn cục.

---

## 1. Bối cảnh & Mục tiêu nâng cấp

Phân hệ `goals` hiện tại đã hỗ trợ phân tầng mục tiêu (Ban – Phòng – Cá nhân), liên kết `tasks` để tự động tính tiến độ Kết quả then chốt (KR) và thao tác check-in. Theo cảm hứng **Lark OKR**, bản Rust nâng cấp trải nghiệm theo 4 điểm trọng tâm:
1. **Sơ đồ cây căn chỉnh (OKR Alignment Map):** Hiển thị trực quan mối liên hệ "Mục tiêu cấp trên (Parent Objective) ← Đóng góp từ Mục tiêu phòng/cá nhân" giúp Ban Giám đốc nhìn xuyên suốt từ kế hoạch năm của Ban xuống từng phòng chuyên môn.
2. **Nhịp độ Check-in & Chỉ báo tự tin (Confidence Status):** Mỗi lần check-in cập nhật không chỉ % số liệu mà cả trạng thái sức khỏe (`on_track`, `at_risk`, `off_track`) và ghi chú vướng mắc để Trưởng phòng/Lãnh đạo Ban hỗ trợ kịp thời.
3. **Trọng số KR & Nguồn đo đa dạng:** Cho phép gắn trọng số cho từng KR (tổng 100% hoặc tự chuẩn hóa), chọn chế độ tính: *Thủ công*, *Tự động theo % hoàn thành công việc (`tasks`)*, hoặc *Lấy từ cột tổng hợp trên Bảng dữ liệu (`tables`)*.
4. **Hội thoại & Bình luận ngay trên dòng Check-in:** Tương tự Lark OKR, lãnh đạo và đồng nghiệp có thể bình luận, thả ghi nhận ngay dưới từng bản ghi check-in thay vì tách rời khỏi ngữ cảnh tiến độ.

---

## 2. Điểm "Cảm hứng Lark" (Lark OKR)

| Cơ chế Lark OKR | Áp dụng cho Ban QLDA (`CloneBase`) |
|---|---|
| **OKR Alignment Tree & Progress Rollup** | Hai góc nhìn chính: *Danh sách OKR theo chu kỳ* (Quý IV/2026, Năm 2026) và *Bản đồ căn chỉnh* dạng cây dọc/ngang hiển thị % tiến độ cộng dồn có trọng số từ các KR và mục tiêu con. |
| **3-State Confidence Indicator** | Huy hiệu rõ ràng theo chuẩn DESIGN.md: **Đúng tiến độ** (`--ok`), **Có rủi ro** (`--warn`), **Chậm tiến độ** (`--danger`), kèm lịch sử đường cong tiến độ qua các tuần check-in. |
| **Linked Tasks & Auto-Sync KR** | Một KR có thể gắn danh sách đầu việc từ `tasks` (nghe sự kiện `task.done` / `task.status` để tự tính lại `%` hoàn thành) hoặc mở danh sách việc liên kết ngay trong ngăn chi tiết KR. |
| **Check-in Reminder & Cadence** | Nhắc tự động vào sáng thứ Sáu (hoặc cấu hình chu kỳ tuần/2 tuần) cho chủ sở hữu mục tiêu chưa check-in quá 7 ngày. |
| **Granular Visibility (Org / Dept / Custom)** | Mục tiêu mặc định công khai cấp Ban/Phòng để minh bạch; với mục tiêu nhạy cảm về chỉ đạo điều hành, hỗ trợ giới hạn phạm vi xem (`custom_viewers`) được kiểm tra chặt ở tầng truy vấn SQL. |

---

## 3. Luồng nghiệp vụ chi tiết

```mermaid
flowchart TD
    CY["1. Mở chu kỳ (Quý / Năm)"] --> OBJ["2. Thiết lập Objective + Căn chỉnh mục tiêu cấp trên"]
    OBJ --> KR["3. Khai báo KR (Trọng số + Nguồn đo: Thủ công / Tasks / Tables)"]
    KR --> EXEC["4. Vận hành: Task hoàn thành tự đồng bộ KR hoặc Chủ sở hữu Check-in"]
    EXEC --> CONF{"5. Đánh giá Confidence"}
    CONF -->|On Track| NEXT["Tiếp tục chu kỳ"]
    CONF -->|At Risk / Off Track| NOTE["Gắn vướng mắc & Báo Trưởng phòng / Lãnh đạo"]
    NEXT --> SCORE["6. Chốt điểm cuối chu kỳ & Liên kết tham khảo KPI"]
```

---

## 4. Trường dữ liệu đề xuất

> Kế thừa bảng gốc của Node (`goals_cycles`, `goals_objectives`, `goals_krs`, `goals_checkins`, …). Các phần mở rộng cho Lark OKR dùng tiền tố `rs_`:

### 4.1. Căn chỉnh & Độ tự tin mục tiêu (`rs_goal_objective_ext`)

| Cột | Kiểu (SQLite / PG) | Ràng buộc | Mô tả |
|---|---|---|---|
| `objective_id` | `INTEGER` / `BIGINT` | `PK`, tham chiếu `goals_objectives.id` | ID mục tiêu |
| `aligned_parent_id` | `INTEGER` / `BIGINT` | `NULL`, index | ID mục tiêu cấp trên được căn chỉnh vào |
| `confidence_status` | `TEXT` | `NOT NULL DEFAULT 'on_track'` | `on_track` \| `at_risk` \| `off_track` |
| `visibility_scope` | `TEXT` | `NOT NULL DEFAULT 'org'` | `org` \| `dept` \| `custom` |
| `last_checkin_at` | `TEXT` / `TIMESTAMPTZ` | `NULL` | Thời điểm check-in gần nhất (tính quá hạn nhắc) |
| `final_score` | `REAL` / `DOUBLE PRECISION` | `NULL` | Điểm tự đánh giá / lãnh đạo chấm cuối kỳ (`0.0 – 1.0`) |

### 4.2. Nguồn đồng bộ & Trọng số Kết quả then chốt (`rs_goal_kr_ext`)

| Cột | Kiểu (SQLite / PG) | Ràng buộc | Mô tả |
|---|---|---|---|
| `kr_id` | `INTEGER` / `BIGINT` | `PK`, tham chiếu `goals_krs.id` | ID kết quả then chốt |
| `weight_pct` | `INTEGER` | `NOT NULL DEFAULT 100` | Trọng số KR trong Objective (`0..100`) |
| `sync_source` | `TEXT` | `NOT NULL DEFAULT 'manual'` | `manual` \| `tasks` \| `table_rollup` |
| `source_ref_json` | `TEXT` / `JSONB` | `NULL` | Tham chiếu nguồn (`project_id`/`task_ids` hoặc `table_id`/`col_id`) |
| `confidence_status` | `TEXT` | `NOT NULL DEFAULT 'on_track'` | Độ tự tin riêng của từng KR |

---

## 5. API đề xuất

### 5.1. Tuyến kế thừa & Chuẩn hóa từ Node
- Chu kỳ & Mục tiêu: `GET/POST /api/goals/cycles`, `GET/POST /api/goals/objectives`, `GET/PUT/DELETE /api/goals/objectives/:id`
- KR & Check-in: `POST/PUT/DELETE /api/goals/krs...`, `POST /api/goals/krs/:krId/checkin`, `GET /api/goals/scorecard`

### 5.2. Tuyến mở rộng cho Lark OKR

| Method | Đường dẫn | Quyền kiểm tra | Mục đích |
|---|---|---|---|
| `GET` | `/api/goals/alignment-tree` | Đăng nhập + lọc từng nút theo `visibility_scope` | Trả về cây phân cấp căn chỉnh OKR của chu kỳ đang chọn (chỉ gồm các mục tiêu người gọi được phép xem). |
| `PUT` | `/api/goals/objectives/:id/align` | Chủ sở hữu mục tiêu hoặc Trưởng phòng / Ban Giám đốc | Gắn hoặc gỡ liên kết căn chỉnh lên mục tiêu cấp trên (chặn vòng lặp cha-con). |
| `POST` | `/api/goals/krs/:krId/sync` | Chủ sở hữu hoặc hệ thống nội bộ khi có sự kiện `tasks` | Tính lại giá trị KR từ nguồn `tasks` hoặc `tables` và cập nhật % tổng của Objective theo trọng số. |
| `GET` | `/api/goals/overdue-checkins` | Đăng nhập | Lấy danh sách các mục tiêu của tôi (hoặc phòng tôi quản lý) đã quá 7 ngày chưa check-in. |

---

## 6. Ràng buộc bảo mật & Lưu ý triển khai Rust

1. **Lọc quyền trên cây căn chỉnh (`alignment-tree`):** Nếu người dùng B không có quyền xem một mục tiêu `custom` trung gian trong cây, server **phải ẩn hoàn toàn nút đó** (hoặc hiển thị nút ẩn danh không lộ tiêu đề/số liệu nếu cần giữ cấu trúc), tuyệt đối không trả payload mục tiêu riêng tư về client.
2. **Chống vòng lặp căn chỉnh:** Khi cập nhật `aligned_parent_id`, kiểm tra DAG để đảm bảo A không thể căn chỉnh vào con/cháu của chính A.
3. **Liên thông nguồn `tables`/`tasks` có kiểm quyền:** Khi gắn KR đọc số liệu từ `tables`, kiểm tra người cấu hình KR có quyền đọc bảng đó; không cho phép dùng `table_rollup` để trích xuất số liệu từ bảng riêng tư của người khác.
