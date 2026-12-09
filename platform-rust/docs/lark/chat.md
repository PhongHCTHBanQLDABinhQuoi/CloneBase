# Đặc tả thiết kế: Tin nhắn & Cộng tác (Lark Messenger)

> **Phân hệ:** `chat` (Tin nhắn nội bộ) · **Đích triển khai:** `platform-rust` (`mod-chat`)  
> **Trạng thái đối chiếu:** Kế thừa đầy đủ các tuyến đợt 3 (`conversations`, `messages`, `thread`, `locate`, `polls`, `task`, `links`, `forward`, `save`, `webhooks`, `assistant`).  
> **Ranh giới bảo mật:** Tin nhắn riêng 1-1 và nhóm kín là dữ liệu nhạy cảm — **quản trị hệ thống (`*`) KHÔNG tự động đọc được** nếu không phải thành viên hội thoại; không chép nội dung tin nhắn vào log hệ thống hay email thông báo.

---

## 1. Bối cảnh & Mục tiêu nâng cấp

Bản Node đợt 3 đã xây dựng hạ tầng tin nhắn nội bộ tương đối hoàn chỉnh: hội thoại 1-1, nhóm/kênh, chủ đề trả lời (`thread_root_id`), định vị tin nhắn (`locate`), tìm kiếm toàn văn (`search`), bình chọn trong nhóm (`polls`), tạo công việc (`task`) và liên kết ngược sang Đề xuất (`links`), chuyển tiếp (`forward`), lưu tin (`save`), webhook vào kênh (`webhooks`), và trợ lý tóm tắt buổi sáng (`assistant`).

Theo cảm hứng **Lark Messenger**, người dùng Ban QLDA cần nâng cấp trải nghiệm từ "nhắn tin rời rạc" sang **không gian điều phối công việc theo ngữ cảnh**:
1. **Thread tập trung (Side-panel Thread):** Thảo luận sâu về một hồ sơ/văn bản mở ở ngăn phụ bên phải thay vì làm trôi luồng tin chính của kênh.
2. **Tabs ghim ngữ cảnh trên đầu kênh (Pinned Tabs & Pinned Messages):** Mỗi nhóm dự án hoặc phòng ban có thanh Tab ghim cố định danh sách Công việc liên quan, Đề xuất đang chờ, Tài liệu hay dùng và Tin nhắn đã ghim.
3. **Thẻ tương tác đa năng (Interactive Bot/System Cards):** Khi `requests`, `meetings`, hoặc `tasks` gửi thông báo qua bot/webhook vào kênh hoặc tin nhắn hệ thống, hiển thị thành **Thẻ cấu trúc có nút bấm** (Duyệt nhanh đề xuất, Xác nhận tham dự họp, Nhận việc) ngay trong khung chat.
4. **Phân nhóm danh sách hội thoại & Dấu chưa đọc thông minh:** Tách nhóm *Đã ghim / Ưu tiên*, *Nhóm công việc*, *Tin trực tiếp*, *Thông báo tự động (Bot)*, kèm bộ lọc *Chưa đọc* và *@Nhắc tôi*.

---

## 2. Điểm "Cảm hứng Lark" (Lark Messenger)

| Cơ chế Lark Messenger | Áp dụng cho Ban QLDA (`CloneBase`) |
|---|---|
| **Side-by-side Thread Panel** | Mỗi tin nhắn có nút "Trả lời trong chủ đề"; khi có ≥ 1 phản hồi, tin gốc hiện thanh tóm tắt số phản hồi + avatar người tham gia; bấm vào mở ngăn Thread bên phải song song khung chat chính. |
| **Chat Tabs (Ngữ cảnh theo nhóm)** | Trên thanh tiêu đề hội thoại nhóm có dải Tab: *Tin nhắn*, *Tệp & Ảnh*, *Công việc & Đề xuất liên kết*, *Ghim*. Cho phép ghim thêm 1 liên kết nội bộ (`/tasks/...`, `/tables/...`) làm tab của nhóm. |
| **Interactive Action Cards** | Tin nhắn từ Bot/Webhook hỗ trợ `msg_type = 'card'` với tiêu đề màu ngữ nghĩa (Info/Warn/Ok), bảng tóm tắt key-value và hàng nút hành động gọi API tương ứng (ví dụ `requests/quick-action`, `meetings/rsvp`). |
| **Buzz / Urgent Ping (Nhắc khẩn có kiểm soát)** | Cho phép đánh dấu tin nhắn quan trọng (`urgent` trong nhóm công việc) để nổi bật viền cảnh báo và phát âm báo/SSE ưu tiên; giới hạn tần suất để tránh lạm dụng. |
| **Quick Convert to Task / Approval** | Menu thao tác nhanh ngay trên từng bong bóng tin nhắn: *Tạo công việc*, *Gắn vào Đề xuất*, *Lưu vào mục Đã lưu*, *Chuyển tiếp*, *Ghim lên kênh*. |
| **Morning Digest Bot (Trợ lý buổi sáng)** | Tận dụng `assistant` có sẵn: mỗi sáng gửi một thẻ tổng hợp riêng tư cho từng người (việc sắp đến hạn hôm nay, đề xuất chờ tôi duyệt, lịch họp trong ngày) kèm link mở thẳng từng mục. |

---

## 3. Luồng nghiệp vụ chi tiết

```mermaid
flowchart LR
    U["Người dùng / Webhook / Module"] -->|Gửi tin / Thẻ card| MSG["Lưu tin nhắn & Gắn thread_root_id"]
    MSG -->|SSE realtime qtdh:chat| REC["Thành viên hội thoại (đã trừ người tắt thông báo)"]
    REC -->|Mở ngăn Thread| TH["Thảo luận sâu không trôi kênh chính"]
    REC -->|Bấm nút trên Thẻ Card| ACT["Gọi API module đích (Requests / Meetings / Tasks)"]
    ACT -->|Cập nhật kết quả| MSG_UPD["Cập nhật trạng thái Thẻ Card tại chỗ (VD: Đã duyệt)"]
    REC -->|Menu tin nhắn| LNK["Tạo Task / Liên kết Đề xuất (ghi chat_message_links)"]
```

### Quy tắc đồng bộ & đọc tin
- **Trạng thái đã đọc (`last_read_msg_id`):** Cập nhật khi người dùng cuộn xuống cuối khung hội thoại hoặc mở Thread; tính chính xác số chưa đọc theo từng hội thoại và tổng huy hiệu trên thanh bên.
- **Trạng thái thẻ tương tác:** Khi một thẻ Đề xuất được duyệt ở màn hình Đề xuất hoặc ngay trong Chat, hệ thống cập nhật trạng thái card trong hội thoại (hoặc đẩy sự kiện SSE `chat:card_updated`) để tránh việc người thứ hai bấm lại nút đã xử lý.

---

## 4. Trường dữ liệu đề xuất

> Kế thừa bảng gốc của Node (`chat_conversations`, `chat_members`, `chat_messages`, `chat_polls`, `chat_message_links`, `chat_webhooks`, …). Các bảng bổ sung cho tính năng Lark Messenger đặt tiền tố `rs_`:

### 4.1. Phân loại & ghim hội thoại theo người dùng (`rs_chat_member_prefs`)

| Cột | Kiểu (SQLite / PG) | Ràng buộc | Mô tả |
|---|---|---|---|
| `conversation_id` | `INTEGER` / `BIGINT` | `NOT NULL` | ID hội thoại |
| `user_id` | `INTEGER` / `BIGINT` | `NOT NULL` | ID thành viên |
| `is_pinned` | `INTEGER` / `BOOLEAN` | `NOT NULL DEFAULT 0` | Ghim hội thoại lên đầu danh sách |
| `is_muted` | `INTEGER` / `BOOLEAN` | `NOT NULL DEFAULT 0` | Tắt thông báo (chỉ báo badge khi có `@mention` trực tiếp) |
| `folder_label` | `TEXT` | `NULL` | Nhãn phân nhóm cá nhân (`priority` \| `project` \| `bot`) |
| `last_read_msg_id` | `INTEGER` / `BIGINT` | `NOT NULL DEFAULT 0` | Mốc ID tin nhắn đã đọc gần nhất |
| `draft_text` | `TEXT` | `NULL` | Bản nháp đang gõ dở (đồng bộ nhẹ) |

*(Khóa chính ghép `(conversation_id, user_id)`).*

### 4.2. Tab tài nguyên ghim đầu kênh (`rs_chat_tabs`)

| Cột | Kiểu (SQLite / PG) | Ràng buộc | Mô tả |
|---|---|---|---|
| `id` | `INTEGER` / `BIGINT` | `PK AUTOINCREMENT` | ID tab |
| `conversation_id` | `INTEGER` / `BIGINT` | `NOT NULL`, index | ID hội thoại |
| `title` | `TEXT` | `NOT NULL` | Tên tab (tối đa 40 ký tự) |
| `tab_type` | `TEXT` | `NOT NULL` | `link` \| `task_list` \| `table` \| `drive_folder` |
| `target_path` | `TEXT` | `NOT NULL` | Đường dẫn nội bộ (vd: `/tasks/projects/5`, `/tables/2`) |
| `sort_order` | `INTEGER` | `NOT NULL DEFAULT 0` | Thứ tự hiển thị |
| `created_by` | `INTEGER` / `BIGINT` | `NOT NULL` | Người ghim tab |

### 4.3. Thẻ tương tác & Cập nhật trạng thái thẻ (`rs_chat_cards`)

| Cột | Kiểu (SQLite / PG) | Ràng buộc | Mô tả |
|---|---|---|---|
| `message_id` | `INTEGER` / `BIGINT` | `PK`, tham chiếu `chat_messages.id` | ID tin nhắn chứa thẻ |
| `source_module` | `TEXT` | `NOT NULL` | `requests` \| `meetings` \| `tasks` \| `webhook` |
| `source_entity_id` | `INTEGER` / `BIGINT` | `NULL` | ID bản ghi nguồn (nếu là thẻ nội bộ) |
| `card_schema_json` | `TEXT` / `JSONB` | `NOT NULL` | Cấu trúc thẻ (header, tone, fields[], actions[]) |
| `card_state` | `TEXT` | `NOT NULL DEFAULT 'active'` | `active` \| `resolved` \| `expired` |
| `resolved_summary` | `TEXT` | `NULL` | Dòng kết quả thay thế nút bấm khi đã xử lý (vd: "Đã duyệt bởi Trưởng phòng lúc 09:42") |
| `updated_at` | `TEXT` / `TIMESTAMPTZ` | `NOT NULL` | Thời điểm cập nhật thẻ |

### 4.4. Tin nhắn đã ghim & Nhắc khẩn (`rs_chat_pins`)

| Cột | Kiểu (SQLite / PG) | Ràng buộc | Mô tả |
|---|---|---|---|
| `id` | `INTEGER` / `BIGINT` | `PK AUTOINCREMENT` | ID bản ghi ghim |
| `conversation_id` | `INTEGER` / `BIGINT` | `NOT NULL`, index | ID hội thoại |
| `message_id` | `INTEGER` / `BIGINT` | `NOT NULL` | ID tin nhắn được ghim |
| `pinned_by` | `INTEGER` / `BIGINT` | `NOT NULL` | Người ghim |
| `pinned_at` | `TEXT` / `TIMESTAMPTZ` | `NOT NULL` | Thời điểm ghim |

---

## 5. API đề xuất

### 5.1. Tuyến kế thừa từ Node (`tests/contract/news-drive-chat/api-test.js`)
- Hội thoại & Tin nhắn: `GET/POST /api/chat/conversations`, `GET/PUT /api/chat/conversations/:id`, `GET/POST /api/chat/conversations/:id/messages`, `GET /api/chat/messages/:mid`, `GET /api/chat/messages/:mid/thread`, `GET /api/chat/messages/:mid/locate`, `DELETE /api/chat/messages/:mid`
- Tương tác & Liên kết: `POST /api/chat/messages/:mid/task`, `POST /api/chat/messages/:mid/links`, `POST /api/chat/messages/:mid/forward`, `POST /api/chat/messages/:mid/save`, `POST /api/chat/conversations/:id/polls`, `POST /api/chat/messages/:mid/vote`
- Tìm kiếm & Tổng hợp: `GET /api/chat/unread`, `GET /api/chat/search?q=`
- Webhook & Trợ lý: `GET/POST /api/chat/conversations/:id/webhooks`, `DELETE /api/chat/conversations/:id/webhooks/:wid`, `GET /api/chat/assistant`, `PUT /api/chat/assistant/settings`, `POST /api/chat/assistant/preview`, `POST /api/chat/assistant/run`

### 5.2. Tuyến mở rộng cho Lark Messenger

| Method | Đường dẫn | Quyền kiểm tra | Mục đích |
|---|---|---|---|
| `PUT` | `/api/chat/conversations/:id/prefs` | Thành viên hội thoại | Cập nhật `is_pinned`, `is_muted`, `folder_label` cá nhân cho hội thoại. |
| `POST` | `/api/chat/conversations/:id/read` | Thành viên hội thoại | Đánh dấu đã đọc đến `last_read_msg_id`, đẩy lại tổng badge chưa đọc qua SSE. |
| `GET` / `POST` / `DELETE` | `/api/chat/conversations/:id/tabs` | Thành viên (xem); Admin nhóm hoặc thành viên tùy cấu hình (thêm/xóa) | Quản lý dải Tab tài nguyên ghim trên đầu nhóm chat; kiểm tra `target_path` chỉ nhận đường dẫn nội bộ hợp lệ (chống open redirect / XSS). |
| `POST` / `DELETE` | `/api/chat/conversations/:id/pins/:mid` | Thành viên nhóm (hoặc admin nhóm) | Ghim / bỏ ghim tin nhắn quan trọng lên thanh ghim của hội thoại. |
| `POST` | `/api/chat/messages/:mid/react` | Thành viên hội thoại chứa tin nhắn | Thêm hoặc gỡ biểu cảm chuẩn hóa (chỉ cho phép tập mã phản hồi chuẩn như `agree`, `noted`, `done`, `thanks`). |
| `POST` | `/api/chat/messages/:mid/card-action` | Thành viên hội thoại + kiểm quyền thực tế ở module đích | Thực thi hành động trên Thẻ tương tác (`card`), ủy nhiệm xử lý sang `requests`/`meetings`/`tasks`, sau đó cập nhật `card_state` và phát SSE cho các thành viên khác thấy kết quả. |

---

## 6. Ràng buộc bảo mật & Lưu ý triển khai Rust

1. **Cô lập tuyệt đối quyền đọc hội thoại:** Mọi route `/conversations/:id/*` và `/messages/:mid/*` đều phải kiểm tra `EXISTS (SELECT 1 FROM chat_members WHERE conversation_id = ? AND user_id = ?)`; **tuyệt đối không cho phép tài khoản admin (`*`) xem nội dung hội thoại mà mình không tham gia**.
2. **Bảo vệ thẻ tương tác (`card-action`):** Khi hiển thị thẻ Đề xuất hoặc Cuộc họp trong một nhóm có nhiều người, **nút hành động chỉ có hiệu lực với đúng người có quyền ở module đích** (ví dụ: người duyệt bước hiện tại của Đề xuất). Nếu người khác bấm, server phải trả `403 Forbidden` kèm thông báo rõ ràng.
3. **Làm sạch dữ liệu Webhook & Card:** Payload từ webhook ngoài hoặc biểu mẫu gắn link trong `rs_chat_tabs` phải được sanitize nghiêm ngặt (chặn `javascript:`, HTML thô, sự kiện inline) trước khi lưu và render.
4. **Giới hạn tải tệp & Tài khoản khách:** Tuân thủ danh sách `GUEST_BLOCKED_MODULES` (nếu cấu hình chặn khách dùng Chat) và kiểm tra magic-byte qua dịch vụ tệp chung của `platform-core`.
