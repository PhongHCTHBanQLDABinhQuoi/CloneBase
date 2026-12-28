# KQ w3 — Bình luận dùng chung (nhóm `comments`)

Nhánh `core/w3`. Cờ `PORTED_CORE=comments`, **mặc định tắt**.

**Trạng thái GATE: CHƯA XANH HẲN** — (c) đạt; (a) 23/25; (b) 9 ca lỗi nằm ngoài phần bình luận, có cả khi tắt cờ.
Vì vậy chưa ghi nhóm này là "sẵn sàng bật"; HCTH xem mục GATE rồi quyết.

## Đã port

`GET /api/comments`, `POST /api/comments`, `PUT /api/comments/{id}`, `DELETE /api/comments/{id}`
(`crates/platform-web/src/core_comments.rs`). `GET` trả thêm `can_delete`, `can_edit` cho từng bình luận, tính bằng
đúng hàm mà `DELETE`/`PUT` dùng.

## Cách làm và chỗ khác Node

| Điểm | Chi tiết |
|---|---|
| Loại thực thể | Chỉ quyết tại gateway với loại mà Node và sổ Rust quyết giống nhau (`NATIVE`). Loại còn lại chuyển nguyên yêu cầu sang Node; riêng `GET` được gắn thêm hai cờ. |
| Cố ý để ngoài `NATIVE` | `esign_signature` (sổ Rust cho bình luận, Node cấm — tức **nới** quyền), `rc_plan` (Rust chặn bình luận, Node cho), `citizen_template` (Rust chặn quản trị xem, Node cho), `rc_candidate`, và `pr_period`/`pr_row` (Node không đăng ký). |
| `user` | Theo Node (`canView: () => true`), không dùng `UserEntity` của Rust (đòi bản ghi còn sống). |
| Thông báo sau bình luận | Vẫn do Node gửi (người theo dõi, @nhắc tên, SSE, email): gateway ghi bình luận rồi gọi `/_internal/events` tên `core.comment.added`. Tên này không lên kênh sự kiện nên webhook/tự động hóa không nhận. |
| Sửa mã Node | `server/core/services.js` tách `notifyAdded`; `server/core/internal-events.js` nhận `core.comment.added`. |
| Cầu nối tắt | Có Node mà thiếu `INTERNAL_EVENT_SECRET` ⇒ `POST` chuyển hẳn sang Node (không mất thông báo). |
| Mã truy cập API | Yêu cầu có `Authorization` mà không có phiên ⇒ chuyển sang Node. |

**Khi bật cờ: phải triển khai Node cùng bản này** và đặt cùng `INTERNAL_EVENT_SECRET` hai bên. Node bản cũ sẽ không
gửi thông báo cho bình luận đi qua gateway.

## GATE (số liệu thật, 28/12/2026)

**(c) `build.ps1 test`:** 26 + 402 đạt, 0 lỗi, 1 bỏ qua.

**(a) `ra-check.ps1 core-comments`:** 23/25. Hai ca lệch (`input-003`, `input-021`) chỉ khác header: gateway gắn
`Cache-Control: no-store` cho cả lời từ chối CSRF và lỗi JSON hỏng, Node thì không. Lớp header này chung cho mọi
phân hệ (`main.rs`), ngoài phạm vi gói. Bộ request không có `GET` danh sách khác rỗng nên không đụng tới hai cờ mới.

Muốn chạy lại cho đúng: xem mục "Bẫy của bộ GATE" bên dưới.

**(b) `tests/contract/core`:**

| Đích | api-test | comments-test (mới) |
|---|---|---|
| Node | 158 / 0 lỗi | 39 / 0 lỗi |
| Rust, bật `comments` | 148 / 9 lỗi | 42 / 0 lỗi (thêm ca cờ) |
| Rust, tắt cờ (bản dựng trước lượt sửa cuối) | 148 / 9 lỗi | 39 / 0 lỗi |

9 lỗi giống hệt nhau khi bật và tắt cờ: xuất `.xlsx` của `meetings`, `delegation`, `booking/report`, `tasks`; và
5 ca mã truy cập API (Bearer) — gateway chưa nhận mã API ở các tuyến native.

**Đối chiếu quyền Node ↔ Rust** (ngoài yêu cầu): 9 người thuộc các vai trò khác nhau × mọi loại trong `NATIVE` và
các loại cố ý để ngoài × 12 id (có id không tồn tại), hỏi quyền xem và quyền bình luận, trên CSDL seed thêm bản ghi
thử: **0 khác biệt**. Đây là dữ liệu sinh ngẫu nhiên, không phủ hết mọi trạng thái nghiệp vụ; sổ thực thể của phân hệ
nào đổi thì phải đối chiếu lại.

## Bẫy của bộ GATE (ảnh hưởng mọi lane)

`scripts/ra/build-rust.ps1` đặt `$env:NODE_UPSTREAM=''`. PowerShell coi đó là **xóa biến**, và `config.rs` lấy mặc định
`http://127.0.0.1:8081` — **cổng của hệ thống thật**. Lượt chạy đầu của w3 vì thế đã thử chuyển tiếp tới 8081 (kiểm
ngay sau đó không có gì lắng nghe ở 8080/8081; các ca đó trả 502). Các lượt sau dùng tệp `.env` tạm ở gốc worktree chứa
`NODE_UPSTREAM=` rồi xóa. **Cần sửa tệp dùng chung trước khi chạy GATE lúc hệ thật đang bật.**

## Chưa làm / cần HCTH quyết

1. Có chấp nhận hai ca lệch header ở (a) và 9 lỗi có sẵn ở (b) để coi nhóm là bật được không.
2. `CommentsPanel.vue` chưa đọc `can_delete` (ngoài gói).
3. Sổ thực thể Rust còn lệch Node ở `esign_signature`, `rc_plan`, `citizen_template`, `rc_candidate`, `user` — gói
   `files` (w4) dùng chung sổ này nên cần xem.
4. Hành vi Node nên siết (đã ghi ở `THIEU-API.md`), bản Rust giữ nguyên.
