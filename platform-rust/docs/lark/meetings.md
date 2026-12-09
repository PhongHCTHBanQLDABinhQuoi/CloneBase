# Đặc tả thiết kế: Cuộc họp & Lịch điều hành (Lark Calendar & Meetings)

> **Phân hệ:** `meetings` (+ liên kết `booking`, `tasks`) · **Đích triển khai:** `platform-rust` (`mod-meetings`)  
> **Phối hợp song song:** Claude (terminal) đang port lõi `meetings.rs` theo dialect SQLite trên nhánh `module/meetings`. Tài liệu này bổ sung góc nhìn thiết kế trải nghiệm kiểu **Lark Calendar + Meetings** để giao diện Rust thống nhất về sau.  
> **Ranh giới bảo mật:** Chỉ chứa nghiệp vụ lịch họp, phòng họp, chương trình, biểu quyết, kết luận (non-PII). Không lộ địa chỉ thư khách mời ra ngoài thành phần ban tổ chức.

---

## 1. Bối cảnh & Hiện trạng CloneBase

Theo kiểm kê đợt 3 (`tests/contract/meetings-booking/meetings-booking-api.mjs`), phân hệ Lịch họp đã có các khối nghiệp vụ rất đầy đủ cho cơ quan nhà nước:
- Tạo cuộc họp gắn phòng họp (`booking` chống trùng hai chiều), chủ trì, thư ký, thành viên và khách mời ngoài cơ quan (chỉ ban tổ chức thấy email khách).
- Chương trình họp (`agenda`) có người trình bày và thời lượng từng mục; chuẩn bị trước họp (`prep`) giao cả cho người ngoài thành phần; ghi chú chung (`notes`) và ghi chú cá nhân bí mật (`my-note`).
- Biểu quyết (`polls`) hỗ trợ bỏ phiếu kín (`secret: true`) và chọn nhiều phương án (`multi: true`), xuất Excel kết quả.
- Kết luận cuộc họp (`conclusions`) với quy trình **Thư ký trình → Chủ trì duyệt / trả lại → Phát hành thông báo**, tự giao việc sang `tasks`, hỗ trợ ẩn/hiện theo phạm vi hạn chế (`visibility: 'restricted'`), in giấy mời / biên bản / thông báo (`print-data`) và xuất mẫu Word `.docx` theo NĐ 30/2020.

**Điểm cần nâng cấp theo cảm hứng Lark Calendar & Meetings:**
1. **Tìm giờ trống thông minh (Free/Busy Find Time):** Khi lên lịch họp Ban Giám đốc + nhiều phòng ban, người tạo hiện chưa nhìn thấy song song lịch bận của từng người tham dự, lịch nghỉ phép (`timeoff`) và lịch trống phòng họp trên một trục thời gian.
2. **Nhóm họp theo chuỗi & Tái sử dụng ngữ cảnh (Recurring Series Workspace):** Cuộc họp giao ban tuần/tháng cần gom chung "Không gian chuỗi họp" để xem lại kết luận kỳ trước, việc tồn từ kỳ trước chuyển sang kỳ này (`carry-over tasks`).
3. **Phòng điều hành họp trực tiếp (Live Meeting Mode):** Gom 3 việc trong lúc họp vào một màn hình chia cột: *Agenda đang chạy có đồng hồ đếm thời lượng* + *Biểu quyết & Điểm danh nhanh* + *Biên bản/Kết luận gắn trực tiếp lệnh Giao việc*.
4. **Thẻ mời & Xác nhận RSVP một chạm:** Tích hợp RSVP (`Tham dự` / `Từ chối kèm lý do` / `Xin dự trực tuyến`) ngay trên lịch và thẻ thông báo/Chat; liên kết đồng bộ lịch `.ics`.

---

## 2. Điểm "Cảm hứng Lark" (Lark Calendar & Meetings)

| Cơ chế Lark | Áp dụng cho Ban QLDA (`CloneBase`) |
|---|---|
| **Find a Time (Free/Busy Grid)** | Khi chọn người tham dự và phòng họp, hiển thị lưới giờ theo trục ngang từng người + phòng họp (chỉ hiện trạng thái *Bận / Nghỉ phép / Đã đặt phòng*, **không lộ tiêu đề cuộc họp mật** của người khác). |
| **Smart Meeting Card (RSVP & Check-in)** | Thẻ cuộc họp gửi qua thông báo/Chat có nút xác nhận tham dự 1 chạm, nút điểm danh (Đúng giờ / Muộn / Vắng phục vụ KPI) cho thư ký, và hiển thị badge xung đột lịch nếu trùng giờ. |
| **Live Meeting Workspace (Agenda + Timer + Notes)** | Giao diện chi tiết cuộc họp khi đang diễn ra cho phép chạy đồng hồ từng mục `agenda`, mở nhanh phiếu biểu quyết ngay cạnh mục đang thảo luận, và ghi `my-note` song song với biên bản chung mà không phải chuyển tab. |
| **Carry-over Action Items** | Với cuộc họp lặp lại (`recurrence`), tự động kéo danh sách kết luận/công việc từ kỳ họp trước chưa hoàn thành lên đầu mục "Rà soát kỳ trước" của kỳ họp mới. |
| **Meeting Minutes + Docx NĐ 30** | Giữ nguyên thế mạnh khu vực công của CloneBase: sau khi chủ trì duyệt kết luận, xuất ngay `.docx` Thông báo kết luận theo thể thức NĐ 30/2020 (`15/TB-BQLDA`) và khóa sửa nội dung trừ khi hủy duyệt để trình lại. |

---

## 3. Luồng nghiệp vụ chi tiết

```mermaid
flowchart TD
    S["1. Lên lịch & Find Time (Check rảnh/bận người + phòng + phép)"] --> INV["2. Mời & Chuẩn bị (Gửi RSVP, giao đầu việc chuẩn bị, đính tài liệu)"]
    INV --> LIVE["3. Diễn ra cuộc họp (Chạy Agenda + Điểm danh + Biểu quyết + Ghi chú)"]
    LIVE --> CON["4. Tổng hợp Kết luận (Thư ký soạn, gắn giao việc sang Tasks)"]
    CON --> SUB["5. Trình Chủ trì duyệt"]
    SUB -->|Trả lại bổ sung| CON
    SUB -->|Phê duyệt| PUB["6. Phát hành Thông báo kết luận & Xuất .docx NĐ 30"]
    PUB --> TASK["7. Tự tạo việc trên Tasks & Theo dõi hoàn thành kỳ sau"]
```

### Các trạng thái cuộc họp & kết luận
- **Cuộc họp:** `scheduled` (đã lên lịch) → `in_progress` (đang họp) → `completed` (đã kết thúc) | `cancelled` (hủy họp, giải phóng phòng đặt bên `booking`).
- **RSVP cá nhân:** `pending` (chưa trả lời) | `accepted` (tham dự) | `tentative` (có thể) | `declined` (vắng có lý do).
- **Điểm danh thực tế (Thư ký ghi nhận):** `on_time` | `late` | `excused` | `absent` (đồng bộ sang nguồn dữ liệu đánh giá KPI tháng).
- **Kết luận cuộc họp:** `draft` → `submitted` → `approved` (nếu sửa một dòng kết luận sau duyệt, hệ thống tự hạ về `draft` theo đúng hành vi contract test).

---

## 4. Trường dữ liệu đề xuất

> Tương thích hoàn toàn với bảng gốc `meetings`, `meeting_agenda`, `meeting_prep`, `meeting_notes`, `meeting_polls`, `meeting_conclusions`, `meeting_guests` của Node / `meetings.rs`. Các phần mở rộng cho Lark Calendar/Live Meeting đặt trong bảng `rs_meeting_*`:

### 4.1. Chuỗi lặp & cấu hình mở rộng (`rs_meeting_ext`)

| Cột | Kiểu (SQLite / PG) | Ràng buộc | Mô tả |
|---|---|---|---|
| `meeting_id` | `INTEGER` / `BIGINT` | `PK`, tham chiếu `meetings.id` | ID cuộc họp |
| `series_id` | `INTEGER` / `BIGINT` | `NULL`, index | ID chuỗi họp lặp lại (`rs_meeting_series.id`) |
| `meeting_mode` | `TEXT` | `NOT NULL DEFAULT 'offline'` | `offline` \| `online` \| `hybrid` |
| `online_link` | `TEXT` | `NULL` | Đường dẫn phòng họp trực tuyến (nếu có) |
| `live_state` | `TEXT` | `NOT NULL DEFAULT 'idle'` | `idle` \| `running` \| `ended` |
| `active_agenda_id` | `INTEGER` / `BIGINT` | `NULL` | Mục chương trình đang thảo luận |
| `agenda_started_at` | `TEXT` / `TIMESTAMPTZ` | `NULL` | Mốc bắt đầu mục hiện tại (tính timer) |
| `ical_uid` | `TEXT` | `NOT NULL` | Định danh chuẩn RFC 5545 để xuất `.ics` cập nhật lịch |
| `ical_seq` | `INTEGER` | `NOT NULL DEFAULT 0` | Số phiên bản lịch `.ics` (tăng khi đổi giờ/hủy) |

### 4.2. Chuỗi họp định kỳ (`rs_meeting_series`)

| Cột | Kiểu (SQLite / PG) | Ràng buộc | Mô tả |
|---|---|---|---|
| `id` | `INTEGER` / `BIGINT` | `PK AUTOINCREMENT` | ID chuỗi họp |
| `title` | `TEXT` | `NOT NULL` | Tên chuỗi (vd: "Giao ban Ban Giám đốc thứ Hai") |
| `rrule_json` | `TEXT` / `JSONB` | `NOT NULL` | Quy tắc lặp (`freq`: weekly/monthly, `interval`, `byweekday`, `until`/`count`) |
| `carry_over_tasks` | `INTEGER` / `BOOLEAN` | `NOT NULL DEFAULT 1` | Tự hiển thị việc tồn từ kỳ họp trước |
| `created_by` | `INTEGER` / `BIGINT` | `NOT NULL` | Người tạo chuỗi |

### 4.3. Điểm danh & Phản hồi RSVP (`rs_meeting_attendance`)

| Cột | Kiểu (SQLite / PG) | Ràng buộc | Mô tả |
|---|---|---|---|
| `meeting_id` | `INTEGER` / `BIGINT` | `NOT NULL` | ID cuộc họp |
| `user_id` | `INTEGER` / `BIGINT` | `NOT NULL` | ID thành viên được mời |
| `rsvp_status` | `TEXT` | `NOT NULL DEFAULT 'pending'` | `pending` \| `accepted` \| `tentative` \| `declined` |
| `rsvp_note` | `TEXT` | `NULL` | Lý do vắng / ghi chú tham dự |
| `checkin_status` | `TEXT` | `NULL` | `on_time` \| `late` \| `excused` \| `absent` |
| `checkin_at` | `TEXT` / `TIMESTAMPTZ` | `NULL` | Thời điểm điểm danh |
| `updated_by` | `INTEGER` / `BIGINT` | `NULL` | Thư ký hoặc chính người dùng cập nhật |

*(Khóa chính ghép `(meeting_id, user_id)`).*

---

## 5. API đề xuất

### 5.1. Tuyến kế thừa từ Node (`tests/contract/meetings-booking/meetings-booking-api.mjs`)
- Cuộc họp: `GET/POST /api/meetings`, `GET/PUT/DELETE /api/meetings/:id`, `GET /api/meetings/stats`
- Chương trình & Chuẩn bị: `POST /api/meetings/:id/agenda`, `PUT /api/meetings/agenda/:aid`, `POST /api/meetings/:id/agenda/reorder`, `POST /api/meetings/:id/prep`, `PUT/DELETE /api/meetings/prep/:pid`, `POST /api/meetings/prep/:pid/done|undo`
- Ghi chú & Biểu quyết: `PUT /api/meetings/:id/my-note`, `POST /api/meetings/:id/notes`, `PUT /api/meetings/notes/:nid`, `POST /api/meetings/:id/polls`, `POST /api/meetings/polls/:plid/vote|close|reopen`, `GET /api/meetings/polls/:plid/export`, `DELETE /api/meetings/polls/:plid`
- Kết luận & Khách mời & Xuất bản: `POST /api/meetings/:id/conclusions`, `PUT /api/meetings/conclusions/:cid`, `PUT /api/meetings/:id/conclusion/settings`, `POST /api/meetings/:id/conclusion/submit|approve|return|send`, `POST /api/meetings/:id/guests`, `DELETE /api/meetings/guests/:gid`, `POST /api/meetings/:id/guests/send`, `GET /api/meetings/:id/print-data`, `GET /api/meetings/:id/docx`, `GET/POST /api/meetings/templates`, `DELETE /api/meetings/templates/:tid`

### 5.2. Tuyến mở rộng cho Lark Calendar & Live Meeting

| Method | Đường dẫn | Quyền kiểm tra | Mục đích |
|---|---|---|---|
| `GET` | `/api/meetings/availability` | Đăng nhập | Truy vấn khung giờ rảnh/bận (`free` / `busy` / `leave`) cho danh sách `user_ids[]` và `room_ids[]` trong khoảng `from`–`to`; chỉ trả khoảng giờ bận, ẩn tiêu đề họp riêng tư. |
| `GET` | `/api/meetings/calendar` | Đăng nhập | Dữ liệu lưới lịch ngày/tuần/tháng hợp nhất cuộc họp của tôi, lịch phòng và ngày nghỉ phép được chia sẻ. |
| `POST` | `/api/meetings/:id/rsvp` | Thành viên được mời (`member`, `chair`, `secretary`) | Cập nhật xác nhận tham dự (`accepted` / `tentative` / `declined` + `note`). |
| `POST` | `/api/meetings/:id/checkin` | Chủ trì hoặc Thư ký cuộc họp | Điểm danh hàng loạt hoặc từng người (`on_time`, `late`, `excused`, `absent`). |
| `POST` | `/api/meetings/:id/live/agenda/:aid` | Chủ trì hoặc Thư ký cuộc họp | Chuyển mục chương trình đang chạy (`active_agenda_id`) và ghi nhận mốc thời gian điều phối cuộc họp. |
| `GET` | `/api/meetings/:id/carry-over` | Thành viên xem được cuộc họp | Lấy danh sách kết luận/việc giao từ kỳ họp trước trong cùng `series_id` chưa ở trạng thái `done`. |
| `GET` | `/api/meetings/:id/ics` | Thành viên xem được cuộc họp | Xuất tệp lịch `.ics` chuẩn RFC 5545 để thêm vào lịch cá nhân/Outlook. |

---

## 6. Ràng buộc bảo mật & Lưu ý phối hợp

1. **Bảo mật Free/Busy (`/api/meetings/availability`):** Tuyệt đối chỉ trả về `start_at`, `end_at`, `status: "busy" | "timeoff"` — **không trả về `title`, `location`, hay danh sách người họp** của những cuộc họp mà người đang tìm giờ trống không có quyền xem.
2. **Bảo vệ ghi chú riêng & khách mời:** `my-note` chỉ trả về cho chính `user_id` sở hữu; `guests_list` (có email khách) chỉ trả về cho người tạo/chủ trì/thư ký, thành viên thường nhận mảng rỗng (đúng theo contract test).
3. **Phối hợp với nhánh `module/meetings`:** Không thay đổi đường dẫn hoặc payload trả về của các tuyến `meetings` đang có trong `meetings.rs`; các tuyến mới (`/availability`, `/calendar`, `/rsvp`, `/live/*`) khai báo tách biệt và đặt route tĩnh (`/availability`, `/calendar`, `/stats`, `/templates`) trước `/{id}` trong Axum.
