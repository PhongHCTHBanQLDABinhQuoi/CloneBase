# Giao diện `chat` — Tin nhắn nội bộ : đối chiếu cũ ↔ `/ui` ↔ API

> Tệp cũ: public/js/modules/chat.js (1428 dòng) · Tệp mới: platform-rust/web/src/views/ChatView.vue (358 dòng) + platform-rust/web/src/views/chat/ (21 tệp, 2466 dòng: AdminTab, AssistantTab, ChatAvatar, ChatSidebar, ConversationPane, ForwardModal, GroupFormModal, HitList, InfoPanel, MessageComposer, MessageFiles, MessageItem, MessageText, PollModal, RequestModal, SavedTab, SidePanel, TaskModal, ThreadPanel, WebhookSection, chatUtils.js) + api/chat.js · Ngày lập: 24/12/2026 · chấm lại 25/12/2026 trên giao diện đã làm lại

## 1. Tóm tắt

- Số chức năng (dòng bảng mục 2): 61 · `/ui` đã Có: 58 · Một phần: 2 · Thiếu: 1 → mức phủ ≈ 96,7% (Có = 1, Một phần = 0,5) — chấm lại 25/12/2026
- **Cửa sổ chat nổi đã có nhưng đọc sai dữ liệu** (dòng 10, 11): `FloatingChat.vue` nghe `detail.action/preview/conversation_id` trong khi sự kiện có dạng `{type, data}` → thông báo nổi không bao giờ hiện, cửa sổ đang mở không tự nhận tin mới. Máy chủ chỉ gửi chuông `chat.direct` cho người **đang ngoại tuyến** (`skip_online`).
- Thiếu sót nhỏ duy nhất còn lại: dòng "N người đã xem" mới hiện số và danh sách tên khi rê chuột, **chưa có ảnh đại diện** người đã xem (dòng 21).
- Không còn lỗi đọc sai trường nào trong 3 lỗi cũ: xem trước tin cuối dựng từ `last_message` đúng dạng (`lastPreview`), huy hiệu chưa đọc đọc `unread`, tin "của tôi" so `user_id`; tin thu hồi, tin hệ thống, tin bình chọn và tin của bot đều có cách hiển thị riêng.
- Điểm tốt: đây là phân hệ phủ sâu nhất — đã có **thời gian thực đầy đủ** (`/api/events` → `qtdh:chat`: tin mới, sửa, thu hồi, cảm xúc, đang soạn, đã đọc, hội thoại bị gỡ), phân trang 2 chiều `before`/`after`/`around` có giữ vị trí cuộn, bù tin khi tab ẩn trở lại, luồng trả lời, bình chọn, webhook, Trợ lý điều hành và trang Quản lý kênh.
- Tất cả nội dung tin đều dựng bằng template (`MessageText`, không `v-html`); webhook chỉ hiện đường dẫn bí mật một lần; màn khóa cho người không phải thành viên chặn đúng cả quản trị hệ thống.

## 2. Bảng chức năng (theo giao diện cũ)

Tuyến Rust thật: `platform-rust/crates/platform-web/src/chat.rs` + `chat/extra.rs`. Thời gian thực: máy chủ đẩy qua SSE `GET /api/events` (Node giữ kết nối, đi qua cổng), sự kiện tên `module` có `{module:'chat', type, data}`; các `type`: `message.new`, `message.update`, `typing`, `read`, `conversation.update`, `conversation.removed`.

| # | Nhóm / màn hình | Chức năng (người dùng làm được gì) | API (METHOD đường-dẫn) | `/ui` | Ghi chú cho người dựng |
|---|---|---|---|---|---|
| 1 | Cột hội thoại | Danh sách hội thoại: ảnh đại diện (màu nhóm; chấm xanh trực tuyến với 1-1), tên, xem trước tin cuối ("Bạn: …", tên người gửi trong nhóm, "đã được thu hồi", "[Tệp đính kèm]"), thời gian ngắn, biểu tượng đã ghim / đã tắt thông báo, huy hiệu số chưa đọc, huy hiệu "@" | GET /api/chat/conversations | **Có** (đủ ảnh đại diện + màu, chấm trực tuyến, xem trước đúng dạng "Bạn: …" / tên người gửi / "đã được thu hồi" / "[Tệp đính kèm]", thời gian ngắn, biểu tượng ghim – tắt báo, huy hiệu chưa đọc và "@") | Trường: `id, kind(direct\|group\|bot), name, color, description, partner{id,full_name,avatar_color,username,online}, unread, mention, pinned, muted, member_count, my_role, admin_only_post, auto_scope, last_message_at, last_message{user_id,user_name,kind,body,recalled,has_files}`. |
| 2 | Cột hội thoại | Tìm hội thoại (không dấu) và gợi ý đồng nghiệp chưa từng nhắn để bắt đầu trò chuyện | lọc trên trình duyệt + danh bạ /api/directory/* Node (proxy) · POST /api/chat/direct | **Có** (tìm không dấu; mục "Nhắn tin mới với" gợi ý đồng nghiệp chưa từng nhắn) | |
| 3 | Cột hội thoại | Lọc nhanh: Tất cả / Chưa đọc / Nhóm / Cá nhân | — (lọc trên dữ liệu mục 1) | **Có** | |
| 4 | Cột hội thoại | "Nhắn tin mới": chọn một người → mở (hoặc tạo) hội thoại 1-1 | POST /api/chat/direct `{user_id}` → `{id}` | **Có** | |
| 5 | Cột hội thoại | "Tạo nhóm / kênh": tên, mô tả, màu, "chỉ quản trị kênh được đăng", thành viên; tùy chọn thành viên tự động theo phòng ban (gồm tổ trực thuộc) / toàn cơ quan / vai trò | POST /api/chat/conversations `{name,description,color,admin_only_post,member_ids[],auto_scope,department_id,include_subdepts,auto_roles[]}` | **Có** (đủ tên, mô tả, màu, chỉ quản trị đăng, thành viên, tự đồng bộ phòng / toàn cơ quan / vai trò kèm tổ trực thuộc; lựa chọn phạm vi ẩn hiện theo quyền) | Đồng bộ "toàn cơ quan"/"vai trò" chỉ cho người có quyền `chat.manage_all`; "theo phòng" cho trưởng phòng của phòng đó. |
| 6 | Điều hướng | Địa chỉ riêng cho từng hội thoại (`/chat/{id}`), tham số `?msg=` nhảy tới một tin, liên kết `/chat/msg/{mid}` tự tìm hội thoại chứa tin | GET /api/chat/messages/{mid}/locate → `{conversation_id, thread_root_id}` | **Có** (`/chat/{id}`, `?msg=`, `/chat/msg/{mid}` định vị qua `/locate`; địa chỉ app dùng dạng `/chat?c=`) | Thông báo chuông và liên kết "nguồn" của công việc trỏ tới các địa chỉ này. |
| 7 | Cột hội thoại | Tìm trong mọi tin nhắn (≥ 2 ký tự, có dấu hoặc không dấu), bấm kết quả nhảy tới tin | GET /api/chat/search?q= | **Có** | Kết quả: `id, conversation_id, conversation_name, user_name, body, created_at, thread_root_id`. |
| 8 | Cột hội thoại | "Tin đã lưu": danh sách tin mình đã lưu, bấm để mở đúng chỗ, bỏ lưu | GET /api/chat/saved · POST /api/chat/messages/{mid}/save `{saved:false}` | **Có** (thẻ "Tin đã lưu", bấm mở đúng chỗ, bỏ lưu) | |
| 9 | Toàn cục | Huy hiệu tổng số chưa đọc trên mục "Tin nhắn" của thanh bên | GET /api/chat/unread → `{unread, conversations}` | **Có** (`AppShell` gọi `/api/chat/unread`, làm mới theo sự kiện SSE và mỗi 60 giây) | Cập nhật khi có sự kiện `message.new`/`read`. |
| 10 | Toàn cục | Nút chat nổi góc dưới phải ở mọi trang + bảng danh sách nhanh + cửa sổ chat nhỏ (ẩn khi đang ở trang Tin nhắn) | như mục 1 và khung hội thoại | **Một phần** (`FloatingChat.vue` gắn trong `AppShell.vue`: nút, danh sách, cửa sổ nhỏ, gửi tin. LỖI: không tự nhận tin mới; đọc `unread_count`/`recalled_at` thay vì `unread`/`recalled` → mất huy hiệu từng hội thoại, tin thu hồi hiện trống) | Ưu tiên thấp hơn trang chính. |
| 11 | Toàn cục | Thông báo nổi khi có tin 1-1 mới mà không mở hội thoại đó (bỏ qua nếu đã tắt thông báo) | SSE `message.new` | **Thiếu** (đoạn mã trong `FloatingChat.vue` kiểm `detail.action`/`detail.preview` không tồn tại nên không chạy; cần đọc `type`/`data.message`, lọc 1-1 và bỏ hội thoại đã tắt báo) | |
| 12 | Khung hội thoại | Đầu khung: ảnh đại diện, tên, dòng phụ (1-1: trực tuyến + chức danh; nhóm: số thành viên, số đang trực tuyến, kiểu tự động, "chỉ quản trị đăng"); hàng nút Tìm, Ghim, Tệp, Thông tin, "…" | GET /api/chat/conversations/{id} | **Có** (đủ dòng phụ 1-1 / nhóm và hàng nút Tìm, Ghim, Tệp, Thông tin, "…") | Chi tiết trả thêm `members[], perms{post,manage,add_members,leave,pin,delete}, pinned_count, edit_window_hours, is_member, last_read_id`. |
| 13 | Khung hội thoại | Tải 40 tin gần nhất; cuộn lên tự tải tin cũ hơn; khi đang xem giữa lịch sử thì cuộn xuống tải tin mới hơn | GET /api/chat/conversations/{id}/messages?limit=&before=&after=&around= → `{items, has_more_before, has_more_after}` | **Có** (40 tin, `before` / `after` / `around`, giữ vị trí cuộn khi chèn tin cũ, bù tin khi tab ẩn trở lại) | Giữ vị trí cuộn khi chèn tin cũ. |
| 14 | Khung hội thoại | Trình bày tin: gộp các tin liên tiếp cùng người (< 5 phút), vạch ngăn ngày (Hôm nay / Hôm qua / thứ, ngày), tin hệ thống canh giữa, tên mình tô màu | `items[].{kind(text\|system\|poll\|bot), user_id, user_name, avatar_color, created_at}` | **Có** | |
| 15 | Khung hội thoại | Nội dung tin: tự nhận liên kết, giữ xuống dòng; ảnh hiện ngay trong tin (bấm mở to); tệp khác hiện dạng liên kết tải | `items[].files[]` · GET /api/files/{id}?inline=1 — Node (proxy) | **Có** (tách liên kết bằng template, không `v-html`; ảnh hiện trong tin, tệp khác thành liên kết tải) | Luôn thoát ký tự nội dung, không chèn HTML người dùng. |
| 16 | Khung hội thoại | Tin trả lời trích dẫn: hiện khối tin gốc, bấm để nhảy tới tin gốc | `items[].reply_to{id,user_name,body,recalled,has_files}` | **Có** | |
| 17 | Khung hội thoại | Nhãn trên tin: "Chuyển tiếp từ …", "đã sửa", "đã ghim", "đã lưu" | `forwarded, forwarded_from_name, edited, pinned, saved` | **Có** | |
| 18 | Khung hội thoại | Tin đã thu hồi hiện dòng chữ nghiêng "Tin nhắn đã được thu hồi" | `recalled` (khi đó `body=null`, `files=[]`) | **Có** | |
| 19 | Thời gian thực | Tin mới / tin sửa / thu hồi / cảm xúc hiện ngay không cần tải lại; danh sách hội thoại tự sắp lại | SSE GET /api/events — Node (proxy) | **Có** (`AppShell` nối `/api/events`, phát lại thành `qtdh:chat`; khung tin và danh sách đều cập nhật) | Bắt buộc với một ứng dụng nhắn tin. |
| 20 | Thời gian thực | Dòng "… đang soạn tin" | POST /api/chat/conversations/{id}/typing (tối đa 3 giây/lần) + SSE `typing` | **Có** | |
| 21 | Thời gian thực | Dưới tin cuối của mình: "Đã gửi" / "Đã xem" (1-1) hoặc "N người đã xem" kèm ảnh đại diện (nhóm) | `members[].last_read_id` + SSE `read` | **Một phần** (có "Đã gửi" / "Đã xem" / "N người đã xem" kèm danh sách tên khi rê chuột; chưa hiện ảnh đại diện người đã xem) | |
| 22 | Khung hội thoại | Tự đánh dấu đã đọc khi đang ở cuối khung và cửa sổ đang hiển thị | POST /api/chat/conversations/{id}/read `{message_id}` | **Có** (gửi kèm `message_id`, chỉ khi ở cuối khung và tab đang hiển thị; phát `qtdh:notif-read` để làm mới chuông) | Phản hồi `notifications_cleared` → làm mới chấm đỏ chuông. |
| 23 | Khung hội thoại | Nút "Tin nhắn mới" khi đang cuộn lên xem tin cũ mà có tin tới | — | **Có** | |
| 24 | Khung hội thoại | Trạng thái trực tuyến của thành viên (làm mới mỗi phút) | GET /api/chat/presence?ids= — Node (proxy) | **Có** (gọi `/chat/presence` 60 giây/lần, dừng khi tab ẩn) | Bản Rust của chi tiết hội thoại luôn trả `online:false`; phải hỏi tuyến presence của Node. |
| 25 | Khung hội thoại | Màn hình khóa khi mình không phải thành viên (người có quyền quản trị kênh chỉ xem được thành viên, không xem nội dung) hoặc bị gỡ khỏi nhóm giữa chừng | `is_member=false` · 403/404 · SSE `conversation.removed` | **Có** (màn khóa `is_member=false` chỉ mở được khung thành viên; sự kiện `conversation.removed` đóng hội thoại) | Quản trị hệ thống cũng không đọc được nội dung hội thoại mình không tham gia. |
| 26 | Soạn tin | Gửi tin văn bản: Enter gửi, Shift+Enter xuống dòng, ô tự cao theo nội dung | POST /api/chat/conversations/{id}/messages `{body}` | **Có** (ô tự cao, Enter gửi, Shift+Enter xuống dòng, chỉ nối tin vừa tạo vào cuối) | Trả về tin vừa tạo → chỉ cần nối vào cuối. |
| 27 | Soạn tin | Đính kèm tệp, ảnh: chọn tệp, dán ảnh từ bộ nhớ tạm, kéo thả vào khung; hiện danh sách chờ gửi, bỏ từng tệp | tải lên /api/files — Node (proxy) → `file_ids[]` | **Có** (chọn tệp, dán ảnh, kéo thả, danh sách chờ gửi, bỏ từng tệp, tối đa 20 tệp) | |
| 28 | Soạn tin | Gõ `@` hiện gợi ý thành viên (mũi tên chọn, Enter/Tab chèn `@tên_đăng_nhập`) | từ `members[]` | **Có** | Người được nhắc nhận thông báo; hội thoại có huy hiệu "@". |
| 29 | Soạn tin | Trả lời trích dẫn một tin (thanh "Trả lời …" phía trên ô soạn, Esc để bỏ) | body `reply_to_id` | **Có** | |
| 30 | Soạn tin | Kênh thông báo: người không phải quản trị kênh thấy dòng "chỉ quản trị kênh được gửi" thay cho ô soạn (vẫn thả cảm xúc được) | `perms.post=false` | **Có** | |
| 31 | Thao tác tin | Thả cảm xúc (7 biểu tượng), bấm lại để gỡ, rê chuột xem ai đã thả | POST /api/chat/messages/{mid}/react `{emoji}` → tin đã cập nhật | **Có** (7 biểu tượng trong trình đơn tin, bấm lại để gỡ, rê chuột xem ai đã thả) | `reactions[].{emoji,count,user_ids}`. |
| 32 | Thao tác tin | Sửa tin của mình trong thời hạn cho phép (mũi tên lên khi ô trống = sửa tin gần nhất) | PUT /api/chat/messages/{mid} `{body}` | **Có** (theo `edit_window_hours`; mũi tên lên khi ô trống mở sửa tin gần nhất) | Hạn theo `edit_window_hours` của hội thoại (0 = không giới hạn). |
| 33 | Thao tác tin | Thu hồi tin của mình (hỏi xác nhận) | POST /api/chat/messages/{mid}/recall | **Có** | |
| 34 | Thao tác tin | Ghim / bỏ ghim tin; thanh ghim dưới đầu khung (tin ghim mới nhất + "+N tin ghim"); hộp danh sách tin đã ghim | POST /api/chat/messages/{mid}/pin `{pinned}` · GET /api/chat/conversations/{id}/pins | **Có** | Nút theo `perms.pin`. |
| 35 | Thao tác tin | Lưu tin / bỏ lưu | POST /api/chat/messages/{mid}/save `{saved}` | **Có** | |
| 36 | Thao tác tin | Chuyển tiếp tin tới một hay nhiều hội thoại và/hoặc cá nhân, kèm lời nhắn | POST /api/chat/messages/{mid}/forward `{conversation_ids[],user_ids[],note}` | **Có** | Loại hội thoại bot và kênh mình không được đăng khỏi danh sách chọn. |
| 37 | Thao tác tin | Sao chép nội dung · sao chép liên kết tới tin | — | **Có** | |
| 38 | Luồng trả lời | Mở luồng của một tin: tin gốc + các trả lời + ô gửi trong luồng; tin gốc có nhãn "N trả lời trong luồng, gần nhất …" | GET /api/chat/messages/{mid}/thread → `{root, items}` · POST …/messages `{body, thread_root_id}` | **Có** (khung luồng riêng, nhãn "N trả lời trong luồng, gần nhất …" trên tin gốc) | Trả lời trong luồng không tính vào số chưa đọc của hội thoại. |
| 39 | Liên kết việc | Tạo công việc từ tin (điền sẵn tên, mô tả kèm nguồn; chọn người chủ trì, hạn, ưu tiên, người phối hợp) | POST /api/chat/messages/{mid}/task | **Có** (chỉ hiện khi có `tasks.create`) | Chỉ hiện khi có quyền `tasks.create`. |
| 40 | Liên kết việc | Lập đề xuất nháp từ tin (chọn loại, tiêu đề) rồi mở trang đề xuất | GET /api/requests/types?usable=1 · GET /api/requests/types/{id} · POST /api/requests · POST /api/chat/messages/{mid}/links `{kind:'request',target_id}` | **Có** | |
| 41 | Liên kết việc | Dưới tin hiện nhãn liên kết tới công việc / đề xuất đã tạo từ tin đó | `items[].links[].{kind,target_id,label}` | **Có** | |
| 42 | Bình chọn | Tạo bình chọn trong nhóm: câu hỏi, các lựa chọn, chọn nhiều, ẩn danh, hạn | POST /api/chat/conversations/{id}/polls `{question,options[],multi,anonymous,deadline}` | **Có** | Chỉ hội thoại nhóm. |
| 43 | Bình chọn | Thẻ bình chọn trong dòng tin: chọn, gửi phiếu, thanh tỉ lệ, số phiếu, ai đã chọn (khi không ẩn danh) | POST /api/chat/messages/{mid}/vote `{option_ids[]}` | **Có** | `poll{options[].{id,label,count,voter_ids}, my_votes[], voter_count, multi, anonymous, deadline, closed, created_by}`. |
| 44 | Bình chọn | Người tạo đóng bình chọn | POST /api/chat/messages/{mid}/poll-close | **Có** | |
| 45 | Hội thoại | Tìm trong hội thoại, bấm kết quả nhảy tới tin | GET /api/chat/conversations/{id}/search?q= | **Có** | |
| 46 | Hội thoại | "Tệp, ảnh đã chia sẻ": lưới ảnh + danh sách tệp (người gửi, thời điểm) | GET /api/chat/conversations/{id}/files | **Có** (ảnh hiện thành hình thu nhỏ, kèm người gửi và thời điểm, bấm nhảy tới tin) | |
| 47 | Hội thoại | Ghim hội thoại lên đầu danh sách · Tắt / bật thông báo hội thoại | POST /api/chat/conversations/{id}/pin `{pinned}` · POST …/mute `{muted}` | **Có** (trong trình đơn "…" ở đầu khung) | |
| 48 | Thông tin | Hội thoại 1-1: thẻ thông tin người kia (chức danh, phòng, tên đăng nhập, trạng thái) | GET /api/chat/conversations/{id} (`partner`) | **Có** (chức danh, phòng, tên đăng nhập, trạng thái; điện thoại / email chỉ lấy từ danh bạ chung) | Không tự ý hiện thêm số điện thoại/email nếu danh bạ không cho. |
| 49 | Thông tin | Nhóm: tên, mô tả, nhãn (tự động theo …/thủ công, chỉ quản trị đăng), người tạo, danh sách thành viên có lọc, nhãn "Quản trị kênh"/"Tự động" | GET /api/chat/conversations/{id} (`members[].{user_id,full_name,username,title,department_name,role,source,online}`) | **Có** | |
| 50 | Thông tin | Thêm thành viên | POST /api/chat/conversations/{id}/members `{user_ids[]}` | **Có** | `perms.add_members`. |
| 51 | Thông tin | Chỉ định / bỏ quyền quản trị kênh · Mời ra khỏi nhóm | PUT /api/chat/conversations/{id}/members/{uid} `{role:'admin'\|'member'}` · DELETE …/members/{uid} | **Có** (thành viên "tự động" bị khóa không gỡ tay được) | `perms.manage`; thành viên "tự động" không gỡ tay được. |
| 52 | Thông tin | Sửa thông tin nhóm/kênh (cùng biểu mẫu mục 5, không có ô thành viên) | PUT /api/chat/conversations/{id} | **Có** (khi sửa chỉ gửi phần tự đồng bộ nếu thực sự đổi) | `perms.manage`. |
| 53 | Thông tin | Rời nhóm (hỏi xác nhận) | POST /api/chat/conversations/{id}/leave | **Có** | `perms.leave` (thành viên tự động không rời được). |
| 54 | Thông tin | Xóa kênh (hỏi xác nhận) | DELETE /api/chat/conversations/{id} | **Có** | `perms.delete`. |
| 55 | Thông tin | Nhắn riêng với một thành viên ngay từ danh sách thành viên | POST /api/chat/direct | **Có** | |
| 56 | Webhook | Webhook đầu vào của kênh: danh sách (tên bot, mã gợi nhớ, người tạo, lần dùng cuối, số tin, trạng thái), tạo mới (đường dẫn bí mật chỉ hiện một lần + ví dụ gọi), thu hồi | GET · POST /api/chat/conversations/{id}/webhooks · DELETE …/webhooks/{wid} | **Có** (đường dẫn bí mật chỉ hiện một lần kèm nút sao chép, có mã gợi nhớ, số lần gọi, lần dùng cuối, thu hồi) | Chỉ quản trị kênh. Đường dẫn nhận tin: `POST /api/public/chat/hook/{hid}/{token}`. Không ghi đường dẫn bí mật vào nhật ký/giao diện sau lần đầu. |
| 57 | Trợ lý điều hành | Hội thoại bot "Trợ lý điều hành": tin dạng bản tin buổi sáng có các mục (việc đến hạn, quá hạn, đề xuất chờ duyệt, lịch họp) kèm liên kết | `items[].meta{type:'digest',sections[]}`, `kind='bot'` | **Có** (thẻ bản tin có mục, số đếm và liên kết; ô soạn khóa kèm liên kết sang cài đặt trợ lý) | Ô soạn bị khóa, thay bằng liên kết mở cài đặt trợ lý. |
| 58 | Trợ lý điều hành | Bật/tắt nhận bản tin buổi sáng; "Gửi thử bản tin hôm nay cho tôi" | GET · PUT /api/chat/assistant `{enabled}` · POST /api/chat/assistant/preview | **Có** | Trường: `enabled, custom, default_enabled, system_enabled, time, until, skip_empty, can_manage`. |
| 59 | Trợ lý điều hành | Quản trị: giờ gửi, giờ muộn nhất, bật cho toàn hệ thống, "Gửi ngay cho mọi người đã bật" | PUT /api/chat/assistant/settings `{time,until,enabled}` · POST /api/chat/assistant/run | **Có** (có hỏi xác nhận trước khi gửi hàng loạt) | Hiện khi `can_manage`. Gửi hàng loạt phải hỏi xác nhận. |
| 60 | Quản trị | Trang "Quản lý kênh tin nhắn": bảng mọi kênh nhóm (thành viên, kiểu đồng bộ, quyền đăng, quản trị kênh, hoạt động gần nhất), mở thông tin/thành viên, tạo kênh | GET /api/chat/admin/channels → `{items, direct_count}` | **Có** | Quyền `chat.manage_all`; không cho xem nội dung. |
| 61 | Di động | Màn hẹp: một cột, mở hội thoại thì ẩn danh sách, có nút quay lại | — | **Có** | |

## 3. Màn hình và bố cục nên có
1. **Trang Tin nhắn** (`/chat`, `/chat/{id}`): thẻ 2 cột cao hết màn hình. Cột trái ~330px: đầu cột có nút Tìm mọi tin, Tin đã lưu, Trợ lý điều hành, Quản lý kênh (theo quyền), "Nhắn tin", "+ Nhóm"; ô tìm; 4 nút lọc; danh sách hội thoại. Cột phải: khung hội thoại hoặc màn chờ "Chọn một hội thoại" kèm 2 nút tạo.
2. **Khung hội thoại**: đầu khung (thông tin + nút) → thanh tin ghim → vùng tin cuộn (nút tải cũ hơn, vạch ngày, tin, dòng "đã xem") → dòng "đang soạn" / nút "Tin nhắn mới" → ô soạn (thanh trả lời, tệp chờ gửi, nút đính kèm, nút bình chọn, ô nhập, nút gửi).
3. **Trình đơn của từng tin** (nút "…" hoặc rê chuột): hàng 7 cảm xúc; Trả lời trích dẫn, Trả lời trong luồng, Chuyển tiếp, Lưu, Tạo công việc, Lập đề xuất, Sao chép liên kết, Ghim, Sao chép nội dung, Sửa, Thu hồi.
4. **Ngăn / hộp Luồng trả lời** (nên làm ngăn bên phải song song khung chính theo thiết kế kiểu Lark).
5. **Hộp Thông tin hội thoại**: bản 1-1 và bản nhóm (thành viên, thêm, vai trò, rời, xóa, webhook).
6. **Hộp thoại**: Nhắn tin mới, Tạo/Sửa nhóm – kênh, Chuyển tiếp, Tạo bình chọn, Tạo công việc từ tin, Lập đề xuất từ tin, Tìm trong hội thoại, Tìm mọi tin, Tin đã ghim, Tệp đã chia sẻ, Tin đã lưu, Webhook, Trợ lý điều hành.
7. **Trang Quản lý kênh** (`/chat/admin`).
8. **Thành phần toàn cục**: huy hiệu chưa đọc ở thanh bên, nút chat nổi + cửa sổ nhỏ, thông báo nổi tin 1-1.

## 4. Base / Lark có mà hệ thống CHƯA có (cả máy chủ lẫn giao diện)
| Chức năng | Nguồn (Base app / Lark) | Mức cần | Ghi chú |
|---|---|---|---|
| Danh mục để gom nhóm/kênh | Base Message | Thấp | Cơ quan nhỏ, số kênh ít; lọc Nhóm/Cá nhân đã đủ. |
| Mời vào kênh bằng liên kết / mã QR | Base Message | Thấp | Nội bộ đã có thêm thành viên trực tiếp và kênh tự động theo phòng. |
| Gọi thoại / gọi video trong nhóm | Base Message, Lark | Thấp | Ngoài phạm vi hiện tại. |
| "Chủ đề" trong nhóm đúng nghĩa (kênh con) | Base Message | Thấp | Hệ thống có luồng trả lời, gần tương đương. |
| Dải thẻ ngữ cảnh ghim trên đầu nhóm (công việc, đề xuất, tài liệu liên quan) | Lark (`docs/lark/chat.md` — bảng `rs_chat_tabs` mới là đề xuất) | Vừa | Chưa có tuyến `/tabs`. |
| Thẻ tương tác có nút bấm (duyệt nhanh đề xuất, xác nhận dự họp ngay trong tin) | Lark (đề xuất `card-action`) | Vừa | Chưa có tuyến; hiện chỉ có thẻ bản tin buổi sáng dạng liên kết. |
| Nhắc khẩn một tin (nổi bật + báo ưu tiên, có giới hạn tần suất) | Lark | Thấp | |
| Nhãn phân nhóm hội thoại cá nhân (ưu tiên / dự án / bot), lọc "@ nhắc tôi" | Lark | Thấp | Đã có `mention` trên từng hội thoại, có thể lọc phía trình duyệt. |
| Đồng bộ bản nháp đang gõ giữa các thiết bị | Lark | Thấp | |
| Cảm xúc chuẩn hóa bằng mã (đồng ý, đã rõ, xong…) thay cho biểu tượng tự do | Lark | Thấp | Máy chủ hiện nhận biểu tượng trực tiếp. |

## 5. Thứ tự làm đề nghị
1. Sửa cách đọc dữ liệu (`unread`, `last_message{}`, `user_id`, `recalled`, `kind`) và thêm route `/chat/{id}`.
2. Nối thời gian thực qua `/api/events` (tin mới, sửa, đã xem, cập nhật hội thoại) + đánh dấu đã đọc đúng `message_id` + huy hiệu chưa đọc ở thanh bên.
3. Nhắn tin mới 1-1 và tạo nhóm/kênh; lọc Chưa đọc/Nhóm/Cá nhân.
4. Ô soạn đầy đủ: nhiều dòng, đính kèm tệp/ảnh (dán, kéo thả), `@` nhắc tên; hiển thị ảnh/tệp trong tin; phân trang tin cũ.
5. Trình đơn tin: trả lời trích dẫn, cảm xúc, sửa, thu hồi, ghim (kèm thanh ghim), lưu, chuyển tiếp.
6. Thông tin hội thoại + quản lý thành viên + ghim/tắt thông báo hội thoại + rời/xóa.
7. Luồng trả lời; tìm trong hội thoại và tìm mọi tin; tệp đã chia sẻ; tin đã lưu.
8. Bình chọn trong nhóm; tạo công việc / đề xuất từ tin.
9. Trợ lý điều hành, webhook, trang quản lý kênh.
10. Sửa cửa sổ chat nổi (đọc đúng sự kiện và tên trường), thông báo nổi tin 1-1, ảnh người đã xem.
