# Đối chiếu Tin nhắn nội bộ (Base Message) + Ký số (Base Sign) ↔ CloneBase `chat` / `esign`

> **Nguồn Base:** 26 bài Base Message + 24 bài Base Sign (skill `base-assistant`,
> `references/modules/base-message.md`, `base-sign.md`) — **tổng 50 bài, đọc hết**.
>
> **Nguồn CloneBase:** migration `0016_chat.sql`, `0103_goi1_chat.sql`, `0027_esign.sql`,
> `0124_goi02_esign.sql`, `0150_goi5_drive_sign.sql`, `0003_comments.sql`; mã
> `chat.rs` (2.019 dòng) + `chat/{extra,tools,overview}.rs`, `esign.rs` (1.548 dòng) +
> `esign/{ext,extra,overview,pdf,tests}.rs` + `esign/pdf/{cert,img,slip,ttf}.rs`,
> `drive_sign.rs`, `core_comments.rs`. Giao diện: `web/src/views/ChatView.vue` + 24 tệp con,
> `EsignView.vue` + 15 tệp con.

> ## ⚠️ GIỚI HẠN CỦA LẦN ĐO NÀY — PHẢI ĐỌC TRƯỚC
>
> **Đính chính 30/12/2026 (xem [DOI-CHIEU-BASE-API.md](DOI-CHIEU-BASE-API.md) §2.16):**
> **Base Sign CÓ công bố API công khai** tại `documenter.getpostman.com/view/10632027/TzsWsUrj` —
> **1 endpoint** duy nhất (`POST https://sign.{{domain}}/extapiv2/document/get`, nhận
> `access_token`, `start_date`, `end_date`). Riêng **Base Message** đúng là không có API công khai.
>
> ~~**Base KHÔNG công bố API công khai cho Message lẫn Sign.** Bảng 23 sản phẩm ở
> [API-CONG-KHAI-CUA-BASE.md](API-CONG-KHAI-CUA-BASE.md) không có dòng nào cho hai phân hệ này
> (`grep -i "message|sign"` trên tệp đó → **0 kết quả**).~~
>
> Nghĩa là **quy tắc đo số 1 (đo API để biết hợp đồng dữ liệu) KHÔNG áp dụng được ở đây**. Cả
> tài liệu này chỉ dựa vào **bài hướng dẫn** — tức là chỉ thấy phần Base *chọn viết hướng dẫn*.
> Trường dữ liệu, giới hạn kỹ thuật, luồng nội bộ của Base ở hai phân hệ này **chưa đo được**.
>
> Mọi dòng "Base không có" dưới đây đọc là **"50 bài hướng dẫn không nhắc đến"**, không phải
> "sản phẩm Base chắc chắn không có" — đúng bài học của [quy tắc 2](00-CHI-MUC-DOI-CHIEU.md#3-năm-quy-tắc-đo--rút-từ-sáu-lần-sai-thật-trong-một-ngày).

---

## 1. Base Message có gì (26 bài)

**Nhóm / kênh.** Thêm nhóm hoặc kênh (tạo bằng cách @tag thành viên rồi gửi tin đầu tiên) ·
chỉnh sửa (tên, ảnh đại diện, mô tả) · **danh mục quản lý nhóm/kênh** · đánh dấu kênh (ghim
lên đầu) · rời kênh · **đóng kênh** (admin đóng, *"mọi người sẽ không thể nhắn tin được nữa"*) ·
xóa kênh.

**Phân quyền trong từng kênh — bốn công tắc rời** (bài *"Cách chỉnh sửa nhóm chat"*):
cho phép thành viên được thêm thành viên khác · **chỉ admin được ghim tin nhắn** ·
**chỉ admin được quyền tag @all** · cho thành viên tạo chủ đề. Cộng một tuỳ chọn khác:
**chặn xoá tin nhắn sau một khoảng thời gian nhất định**.

**Quản trị viên kênh.** Bật "chế độ quản trị viên" rồi chỉ định từng người
(*"Cách phân quyền Admin nhóm/ kênh chat"*). Nếu là admin duy nhất thì phải trao quyền cho
người khác rồi mới rời kênh được.

**Mời vào kênh.** Thêm tay từng người · **link mời + mã QR tải xuống được**; link mất hiệu lực
khi người chia sẻ rời nhóm / bị vô hiệu hoá / kênh bị xoá; chỉ dùng được trong cùng hệ thống.
Kênh đặt *"không cho phép thành viên thêm thành viên"* thì link do member chia sẻ phải
**admin Đồng ý/Từ chối**.

**Trong một kênh.** Ghim tin · **chủ đề (topic)** có nội dung, phân quyền riêng, **chủ đề riêng
tư**, theo dõi (subscribe) · bình chọn (poll) · **tạo công việc** · **tạo đề xuất** ·
**gọi video call** · chuyển tiếp tin nhắn sang kênh khác **hoặc thẳng vào một chủ đề** · xem
toàn bộ tài liệu đã tải lên + tìm theo tên tệp · tắt thông báo · lọc kênh có tin chưa đọc ·
dark mode.

**Sửa / xoá.** Xoá tin đã gửi: chỉ tin của mình, *"tin nhắn được gỡ vẫn lưu vết lịch sử"*.
Xoá hội thoại 1-1: **owner hệ thống** xoá được cuộc chat 1-1 **của người khác**, điều kiện là
hội thoại có **từ 5 tin trở lên**, phải nhập mã xác nhận. Xoá kênh: owner hệ thống là thành
viên, hoặc quản trị kênh (khi kênh < 100 tin).

**Chặn theo tài khoản — ba mức** (ở Base Account, bài *"Cách vô hiệu Base Message của 1 tài
khoản"*): Bật · chặn tạo kênh chat · chặn tạo kênh **và** nhận tin nhắn mới từ người chưa có
kênh chung.

**Giới hạn công bố** (bài FAQ): 200 nhóm · 200 kênh · 1.000 thành viên mỗi nhóm/kênh ·
100 tin được đánh dấu · **10 tệp trong một tin** · quản trị viên / hashtag / danh mục / chủ đề:
không giới hạn.

**Nhóm chat khác kênh chat thế nào** (bài FAQ): tính năng y hệt nhau; khác đúng một điều —
**kênh tạo được nhiều kênh cùng tập thành viên, nhóm chỉ tạo được một**.

---

## 2. Base Sign có gì (24 bài)

**Chữ ký nội bộ.** Tải ảnh chữ ký lên, tên gợi nhớ, kiểu hiển thị *"chỉ có hình ảnh"* hoặc
*"đầy đủ hình ảnh và chữ"*. Không có phương thức xác thực khi ký. Hỗ trợ **ký nháy**, và ký
nhiều chữ ký trong một lần.

**Bảy nhà cung cấp chữ ký số** (bài *"Danh sách các nhà cung cấp…"*) — mỗi cái một bài riêng:

| Nhà cung cấp | Xác thực khi ký | Ký nháy |
|---|---|---|
| Chữ ký nội bộ | không | **có** |
| FPT-CA | Email / Passcode / OTP | **có** |
| VNPT SmartCA | app SmartCA trên điện thoại | không |
| Viettel CA | app MySign | không |
| Cyber HSM | Passcode / OTP | không |
| Mắt Bão HSM | Passcode | không |
| Easy CA (HSM) | APP_ID + Client secret | — |
| USB Token | FPT signplugin | tuỳ nhà cung cấp |

Thêm: **khai báo nhiều máy chủ HSM cùng lúc trong một hệ thống** · liên kết tài khoản ký bằng
mã hợp đồng UUID / mã số thuế / HSM username · **đăng ký chứng thư số mới ngay trong phần mềm**
với FPT (trạng thái Mới → Pending → Active, kèm hoàn thiện hồ sơ giấy) · gia hạn thì cập nhật
UUID mới.

**Luồng ký.** Trình ký **theo cấp ký**: cột *Cấp* 1 → 2 → 3, **kết hợp lần lượt và đồng thời** —
*"cấp 1 hai người ký đồng thời, sau đó lần lượt đến cấp 2 và cấp 3"*, có nút **Sắp xếp lại danh
sách người ký**. **Người xác nhận trước khi ký** (xác nhận thể thức, pháp lý, nêu ý kiến): cài
**người xác nhận mặc định theo từng người ký** (bảng ánh xạ, khoá không cho người dùng sửa),
hoặc linh hoạt; *"nếu có 2 người xác nhận trở lên thì chỉ cần 1 trong số đó xác nhận"*; có
**Quyền xác nhận ưu tiên** và bật/tắt hiển thị người xác nhận.

**SLA.** Thời hạn ký cho người ký và thời hạn xác nhận cho người xác nhận, hiện trên thanh Nhắc
việc. *"SLA mặc định hệ thống đang hỗ trợ là 24h, **chưa hỗ trợ tùy chỉnh**"*.

**Khối nội dung tuỳ chỉnh.** Chèn khối chữ lên văn bản trình ký hoặc **cấp số sau khi ký**;
phân quyền cho Quản lý loại văn bản / Người ký; kiểu chữ Roboto hoặc Times New Roman; màu đen
hoặc xám.

**Vị trí chữ ký.** Kéo chữ ký vào vị trí mong muốn, hoặc **ký theo vị trí đã gợi ý sẵn**.

**Xoá / vô hiệu.** *"File đã trình ký chỉ có thể xóa khi chưa có người ký, và chỉ Người tạo file
có thể xóa"*. Vô hiệu được khi **đã ký xong hoặc đã có ít nhất 1 chữ ký**; owner mặc định có
quyền, người trình ký / người ký / admin Sign được phân quyền thêm.

**Nối với bốn phân hệ khác.** Office (bật trình ký theo *loại văn bản*, chỉ trình ký file đính
kèm) · Request (bật theo *nhóm đề xuất*, có **"chỉ trình ký các tài liệu đã được khoá"** — cấm
tải file từ máy lên, chỉ lấy mẫu in / file đính kèm của đề xuất; tuỳ chỉnh nút khi người duyệt
đồng thời là người ký; **ký tuần tự theo thứ tự người duyệt**) · Workflow (bật theo *giai đoạn*,
tự thêm người xác nhận thành người theo dõi nhiệm vụ) · HRM (hợp đồng lao động + quyết định
nhận tuyển / phát triển sự nghiệp / thôi việc; người ký **phải tự xem được hợp đồng**, nếu
không thì phải vào thẳng Base Sign).

**Tám lỗi thường gặp** — đáng chú ý: *"Signature is invalid — tài liệu sau khi ký đã bị chỉnh
sửa"* (phát hiện ở phía CA, không phải Base kiểm) và *"1003 — file ký đã bị khoá"*.

---

## 3. CloneBase `chat` có gì

**19 bảng** qua 2 migration + **52 endpoint**.

`0016_chat.sql`: `chat_conversations`, `chat_members`, `chat_messages`, `chat_reactions`,
`chat_webhooks`, `chat_polls`, `chat_poll_options`, `chat_poll_votes`, `chat_saved`,
`chat_msg_links`, `chat_assistant_prefs`, `chat_assistant_log`.
`0103_goi1_chat.sql`: `rs_chat_tabs`, `rs_chat_categories`, `rs_chat_labels`, `rs_chat_invites`,
`rs_chat_topics`, `rs_chat_urgent`, `rs_chat_drafts` + **2 trigger SQL**.

### 3.1 Khớp gần một-một với Base Message

| Base Message | CloneBase | Dẫn nguồn |
|---|---|---|
| Nhóm / kênh, 1-1 | `chat_conversations.kind`, `direct_key UNIQUE` | `0016_chat.sql` |
| Quản trị kênh | `chat_members.role = 'admin'` | `chat.rs:55` |
| Ghim kênh lên đầu ("đánh dấu") | `chat_members.pinned` | `/conversations/{id}/pin` |
| Tắt thông báo | `chat_members.muted` | `/conversations/{id}/mute` |
| Lọc kênh chưa đọc | `chat_members.last_read_id` + `/api/chat/unread` | `chat.rs:34` `UNREAD_COND` |
| Ghim tin nhắn | `chat_messages.pinned_at/pinned_by` | `/messages/{mid}/pin` |
| Chuyển tiếp tin | `forwarded_from_id/_name` | `extra.rs:294` `forward` |
| Xoá tin đã gửi, **vẫn lưu vết** | `recalled_at` (xoá nội dung, giữ hàng) | `chat.rs:746` `recall_message` |
| **Chặn xoá tin sau một khoảng thời gian** | setting `chat.edit_window_hours`, mặc định **24 giờ** | `chat.rs:277` |
| Chủ đề (topic) | `rs_chat_topics` — chủ đề là **hội thoại con thật** | `0103`, `tools.rs:275` |
| Bình chọn | `chat_polls` + `_options` + `_votes` | `extra.rs:401` |
| Tạo công việc từ tin | `/messages/{mid}/task` | `extra.rs:527` |
| Tạo đề xuất từ tin | `/messages/{mid}/links`, `chat_msg_links` | `extra.rs:504` |
| Xem tài liệu đã gửi trong kênh | `/conversations/{id}/files` | `extra.rs:280` |
| Danh mục quản lý kênh | `rs_chat_categories` | `0103` |
| Link mời + **mã QR** | `rs_chat_invites` (băm token, hạn dùng, số lượt) + `qr_svg` | `tools.rs:400` |
| Cảm xúc | `chat_reactions` | `/messages/{mid}/react` |
| Chỉ admin được đăng | `chat_conversations.admin_only_post` | `chat.rs:317` |

### 3.2 CloneBase có thêm, 26 bài Base KHÔNG nhắc

| # | Chức năng | Bằng chứng |
|---|---|---|
| A | **Kênh TỰ ĐỘNG theo phòng ban (có cả cây phòng ban con), theo vai trò, toàn cơ quan** — thành viên tự đồng bộ, không ai thêm tay | `chat_conversations.auto_scope/department_id/include_subdepts/auto_roles`; `chat.rs:325` `desired_auto` dùng `WITH RECURSIVE` |
| B | **Rời nhóm cha thì mất quyền ở MỌI chủ đề con**, và **đóng nhóm cha thì đóng mọi chủ đề con** — ép bằng TRIGGER SQL, không phụ thuộc mã | `0103_goi1_chat.sql`: `trg_rs_chat_topic_leave`, `trg_rs_chat_topic_close` |
| C | **Webhook ĐI VÀO kênh**: token băm, giới hạn tần suất, làm sạch HTML/script trước khi đăng | `chat_webhooks`; `extra.rs:80` `cut`, `extra.rs:634` `hook_receive`; `/api/public/chat/hook/{hid}/{token}` |
| D | **Thẻ đề xuất / cuộc họp nhúng trong tin** — tin chỉ lưu loại + mã; **nội dung do từng người xem tự tải theo quyền của chính họ** | `tools.rs:71` `post_card` |
| E | **Nút "Xác nhận" trên thẻ**, mỗi người một lần, ghi bằng một câu lệnh nên bấm đồng thời không mất | `chat.rs:763` `confirm_card` |
| F | **Cảm xúc chuẩn hoá theo nghiệp vụ**: đồng ý · đã rõ · đang làm · đã xong | `chat.rs:29` |
| G | **Tìm kiếm bỏ dấu toàn hệ** (`search_text = unaccent(body)`) + tìm trong một kênh + `/messages/{mid}/locate` nhảy tới tin | `chat_messages.search_text`; `/api/chat/search` |
| H | **Trả lời theo luồng (thread) thật**: `thread_root_id`, `thread_count`, `thread_last_at`, panel riêng | `0016_chat.sql`; `/messages/{mid}/thread` |
| I | **Đánh dấu KHẨN một tin** | `rs_chat_urgent`; `/messages/{mid}/urgent` |
| J | **Bản nháp lưu ở máy chủ** theo từng người × từng hội thoại | `rs_chat_drafts`; `/conversations/{id}/draft` |
| K | **Nhãn cá nhân** (riêng mỗi người) song song với danh mục chung | `rs_chat_labels` |
| L | **Thẻ ngữ cảnh ghim trang web vào kênh** | `rs_chat_tabs`; `/conversations/{id}/tabs` |
| M | **Trợ lý + bản tin sáng tự gửi**: số liệu của riêng người nhận, chỉ đọc, bảng nào chưa có thì bỏ mục đó | `chat_assistant_prefs/_log`; `extra.rs:730` `digest` |
| N | **Lưu tin để đọc sau** (tab riêng) | `chat_saved`; `/api/chat/saved` |
| O | **Admin hệ thống KHÔNG đọc được nội dung tin.** `chat.manage_all` chỉ cho xem danh sách kênh + quản lý thành viên; ở **kênh riêng tư** quyền đó còn **không đủ** để thêm thành viên hay quản webhook | `chat.rs:3–4`, `chat.rs:46–55`, `chat.rs:1255`; `ChatConversationEntity.can_view` = chỉ thành viên (`chat.rs:1522`) |

### 3.3 Base Message có, CloneBase KHÔNG có

| # | Thiếu | Base (dẫn bài) | Ta (dẫn mã) |
|---|---|---|---|
| 1 | **Gọi video call trong nhóm** | *"Base Message: Cách gọi Video call cho 1 nhóm"* | `grep -i "video\|call_url\|jitsi"` trong `chat.rs` + `chat/*.rs` → **0 kết quả** |
| 2 | **Tag `@all`** (và công tắc "chỉ admin được tag @all") | *"Cách chỉnh sửa nhóm chat"* → *"Chỉ admin được quyền tag @all"* | `chat.rs:90`: chỉ nhận `(^\|\s)@([a-z0-9_.]+)` — tên đăng nhập; `grep "@all"` → **0 kết quả** |
| 3 | **Trạng thái "đóng kênh"** (còn đọc được, không nhắn được nữa) | *"Cách Đóng nhóm chat"* — *"khi đóng nhóm chat mọi người sẽ không thể nhắn tin được nữa"* | `chat_conversations` chỉ có `deleted_at` (xoá mềm, biến khỏi danh sách) và `admin_only_post`; **không có cờ đóng** |
| 4 | **Bốn công tắc phân quyền RỜI trong từng kênh** | thêm thành viên · ghim tin · tag @all · tạo chủ đề — bốn tuỳ chọn độc lập | Ta gộp vào **một** công tắc: `admin_only_post` chi phối cả đăng tin, ghim tin (`chat.rs:797`) **và** tạo chủ đề (`tools.rs:280`) — không tách được |
| 5 | **Hàng chờ admin duyệt khi member mời người mới** | *"Khi tick Không cho phép: Admin nhóm/chat có quyền Đồng ý/ Từ chối thêm thành viên"* | `rs_chat_invites` không có cột trạng thái chờ duyệt; `members_add` cho/không cho, không có hàng chờ |
| 6 | **Chặn Message theo từng tài khoản, ba mức** | *"Cách vô hiệu Base Message của 1 tài khoản"* — Bật / chặn tạo kênh / chặn tạo kênh + nhận tin | `seed_perms` (`chat.rs:1549`) chỉ khai **một** quyền `chat.manage_all`; không có quyền "được dùng chat", nên mọi người đang hoạt động đều nhắn được |
| 7 | Dark mode trong chính phân hệ | *"Cách chuyển sang chế độ Dark Mode"* | Có ở tầng giao diện chung (`web/src/theme`), **không** là công tắc của riêng chat — ghi để khỏi đếm nhầm là thiếu |

---

## 4. CloneBase `esign` có gì

**9 bảng** qua 3 migration + **30 endpoint**.

`0027_esign.sql`: `esign_signatures`, `esign_docs`, `esign_signers`, `esign_watchers`,
`esign_versions`, `esign_history`, `esign_user_prefs`. `0124`: `esign_drafts` + cột
`esign_docs.marks`. `0150`: `drive_sign_links`.

### 4.1 Khớp gần một-một với Base Sign

| Base Sign | CloneBase | Dẫn nguồn |
|---|---|---|
| Chữ ký của tôi (ảnh + tên gợi nhớ + mặc định) | `esign_signatures` (`name`, `file_id`, `is_default`, `width/height`) | `esign.rs:496–560` |
| **Ký nháy** | `kind = 'initial'`, vai trò `initial` | `esign.rs:166` `ROLE` |
| Kiểu hiển thị chữ ký | `esign.appearance` + `/appearance/me`: `show_image`, `show_label`, `show_name`, `show_title`, `show_time`, `date_format` (5 dạng), `color` | `ext.rs:19–20`, `ext.rs:203` |
| Vị trí chữ ký kéo thả **và** vị trí gợi ý sẵn | `esign_signers.placements` (toạ độ tỉ lệ theo trang) + `auto_placed` | `ext.rs:382` `auto_placement` |
| Người xác nhận trước khi ký | vai trò `approve`; `/approve` | `esign.rs:1281` |
| Ký tuần tự / đồng thời | `esign_docs.sign_order`, `esign_signers.step` | `esign.rs:938` |
| SLA ký + nhắc việc | `sla_hours`, `sla_due_at`, `sla_reminded_at`, `sla_overdue_at`; `/sla/run`, lịch 30 phút | `ext.rs:390` `sla_check`, `ext.rs:451` |
| Nhắc hạn thủ công | `/{id}/remind`, `reminded_at` | `esign.rs:1375` |
| Vô hiệu file ký | `/{id}/void` → `voided_at/_by/void_reason` | `esign.rs:1345` |
| Khối nội dung / cấp số sau khi ký | vai trò `number` = *"Cấp số, ngày ban hành"*, + `marks: {qr, date}` | `esign.rs:166`, `extra.rs:122` |
| Nối sang Office / Request / Workflow / HRM | `FILE_ENTITIES` = `hrm_decision`, `hrm_contract`, `request`, `workflow_job`, `doc_outgoing`, `doc_incoming`, `doc_outgoing_signed` | `esign.rs:178` |
| Lỗi *"tài liệu sau khi ký đã bị chỉnh sửa"* | `original_sha256` / `final_sha256` / `esign_versions.sha256` — ta **tự kiểm**, không đợi CA báo | `0027_esign.sql` |

### 4.2 CloneBase có thêm, 24 bài Base KHÔNG nhắc

| # | Chức năng | Bằng chứng |
|---|---|---|
| A | **Xác minh tính toàn vẹn SAU KHI KÝ, do chính hệ thống làm**: tải PDF lên đối chiếu SHA-256 với mọi phiên bản đã ghi (*"tệp không được lưu lại"*), và tra theo mã QR | `/api/esign/verify` (`esign.rs:877`), `/verify/{code}` (`esign.rs:871`), `esign_versions.sha256` + `idx_esign_versions_sha` |
| B | **Trang xác nhận + mã QR đóng vào bản cuối**, vẽ QR vector bằng `qrcodegen` | `esign.rs:448` `complete`, `ext.rs:730` `build_certificate`, `pdf.rs:689` `stamp_qr`, `pdf.rs:723` `draw_qr` |
| C | **Biên bản ký — cả JSON lẫn PDF** | `/{id}/record`, `/{id}/record.pdf` (`ext.rs:669`, `ext.rs:777`) |
| D | **Nhật ký ký tách khỏi nhật ký hệ thống**, ghi IP + trình duyệt từng lượt | `esign_history`; `esign_signers.ip/user_agent`; `esign.rs:1148` `client` |
| E | **Ký hàng loạt nhiều hồ sơ một lần, một lần nhập mật khẩu** | `/api/esign/batch-sign` (`ext.rs:490`) |
| F | **Bàn giao lượt ký theo UỶ QUYỀN đang hiệu lực** — chỉ bàn giao được cho người mình đang uỷ quyền trong `dl_delegations`, **và bàn giao KHÔNG mở thêm quyền**: người nhận phải tự xem được mục nguồn (kể cả văn bản mật) | `extra.rs:61` `delegates_now`, `extra.rs:86` `handover`, dòng `core.entities.can_view(&target, …)` |
| G | **SLA đếm theo GIỜ LÀM VIỆC**, trừ ngày lễ, cộng ngày làm bù, có công tắc thứ Bảy — Base nói thẳng *"chưa hỗ trợ tùy chỉnh"*, cứng 24h | `ext.rs:103` `struct Sla`, `ext.rs:121` `Sla::load` (`esign.work_hours`, `work.saturday`, bảng `holidays` kind=`makeup`) |
| H | **Bước cấp số đặt đúng thể thức Nghị định 30**: ô *Số* bên trái, ô *Địa danh, ngày tháng* bên phải, ở đầu trang 1; chữ ngày tháng viết *"Ngày 05 tháng 01 năm 2027"* (thêm số 0) | `ext.rs:378` `number_placements`, `extra.rs:150` `date_text` |
| I | **Chỉ văn thư mới nhận được bước cấp số**, kiểm theo quyền khai tường minh (`docs.outgoing.issue` / `docs.internal.issue`, **không tính `*`**), kể cả quyền thừa hưởng qua nhóm | `ext.rs:309` `number_users`, `esign.rs:1008` |
| J | **Bước cấp số LUÔN là bước cuối** — văn thư điền số *sau khi* lãnh đạo ký | `esign.rs:1126` `number_step_last` |
| K | **Chống dò mật khẩu khi ký**: sai 5 lần trong 15 phút thì khoá chức năng ký 15 phút, mỗi lần sai ghi nhật ký | `esign.rs:381–406` `check_password` |
| L | **Hồ sơ lấy nguồn từ VĂN BẢN MẬT thì `esign.view_all` và cả `*` của quản trị KHÔNG áp dụng** — chỉ người trình, người ký/xác nhận, người theo dõi. Hợp đồng và quyết định nhân sự cũng kín như văn bản mật | `esign.rs:187–205` `secret_src_sql`, `esign.rs:206` `visible_sql` |
| M | **Ảnh chữ ký là tệp riêng tư — KỂ CẢ ADMIN không xem qua API tệp** | `esign.rs:1481` `EsignSigEntity.can_view` |
| N | **Thay thế hồ sơ ký** (nối hai chiều) | `esign_docs.replaces_id` / `replaced_by_id` + `idx_esign_docs_replaces` |
| O | **Nháp trình ký riêng của người soạn** — *"bản nháp của người khác coi như không tồn tại, kể cả với quản trị"* | `esign_drafts`; `extra.rs:51` `own_draft` |
| P | **Lời tuyên bố giá trị pháp lý in vào hồ sơ**: nói rõ chữ ký nội bộ **không thay thế** chữ ký số do tổ chức CA cấp | `ext.rs:325` `disclaimer` |
| Q | **Bình luận trên hồ sơ trình ký** qua tầng lõi dùng chung | `core_comments.rs:28` — `NATIVE` có `esign_doc`; `EsignDocEntity` **không** ghi đè `can_comment`, nên mặc định = `can_view` (`platform-core/src/entity.rs:24`) |
| R | **Báo cáo / thống kê ký** + xuất CSV | `/api/esign/report` (`ext.rs:525` `hours1`, `ext.rs:531` `csv_cell`) |

### 4.3 Base Sign có, CloneBase KHÔNG có

| # | Thiếu | Base (dẫn bài) | Ta (dẫn mã) |
|---|---|---|---|
| 1 | **Chữ ký số CA thật — bảy nhà cung cấp + máy chủ HSM** | FPT-CA, VNPT SmartCA, Viettel CA, Cyber HSM, Mắt Bão HSM, Easy CA, USB Token; *"trong 1 system có thể đồng thời liên kết với nhiều máy chủ HSM khác nhau"* | `ext.rs:299` `provider_list` chỉ hai dòng: `internal` (`configured: true`) và `ca` (**`configured: false`**, ghi rõ *"chưa cấu hình — cần hợp đồng và tích hợp"*). `esign_docs.provider` mặc định `'internal'` |
| 2 | **Luồng ký nhiều CẤP, trộn lần lượt với đồng thời trong CÙNG một lần trình ký** | *"cấp 1 - hai người ký đồng thời, sau đó lần lượt đến cấp 2 và cấp 3"* | `esign.rs:1022`: `step` do máy chủ **suy ra**, `if order == "parallel" { 1 } else { i + 1 }` — client **không truyền `step` được**. Nên hoặc toàn bộ tuần tự, hoặc toàn bộ song song; **không trộn được** |
| 3 | **Người xác nhận MẶC ĐỊNH theo từng người ký** (bảng ánh xạ người ký → người xác nhận, khoá không cho sửa) + **Quyền xác nhận ưu tiên** | *"Thiết lập người xác nhận mặc định cho người ký"*, *"người xác nhận sẽ mờ đi, bạn không chỉnh sửa được"* | Ta chọn tay vai trò `approve` mỗi lần trình ký (`esign.rs:1007`); **không có bảng mặc định**, không có cờ khoá, không có "ưu tiên" |
| 4 | **"Chỉ trình ký các tài liệu đã được khoá"** — cấm tải tệp từ máy lên, chỉ lấy mẫu in / file đính kèm của đề xuất | bài Base Request | `grep "source_only\|require_source"` → **0 kết quả**; danh sách setting `esign.*` (49 khoá) **không có** khoá nào ép nguồn |
| 5 | **Đăng ký / gia hạn chứng thư số ngay trong phần mềm** | FPT: Mới → Pending → Active, Base tự kích hoạt khi FPT xác nhận qua email | Không có vòng đời chứng thư; `esign_signatures` chỉ là ảnh chữ ký |
| 6 | **SLA thời hạn XÁC NHẬN tách riêng khỏi SLA thời hạn KÝ** | hai bài riêng, hai công tắc riêng | Ta dùng **chung** `sla_hours` / `sla_due_at` cho cả lượt `sign` lẫn lượt `approve` (`0027_esign.sql`, `ext.rs:390`) |
| 7 | **Chọn kiểu chữ và màu cho khối nội dung** (Roboto / Times New Roman; đen / xám) | bài *"Thêm khối nội dung vào văn bản trình ký"* | Ta có `color` trong `appearance` nhưng phông là **một** đường dẫn hệ thống: `ext.rs:9` `DEFAULT_FONT = "C:\\Windows\\Fonts\\times.ttf"`, setting `esign.font_path` — không cho chọn theo khối |

---

## 5. Hai điểm Base và ta cố ý khác vì QUY ĐỊNH, không phải ta thiếu

**(1) Chữ ký số chuyên dùng công vụ.** Base bán tích hợp **bảy CA thương mại** cho doanh
nghiệp. Cơ quan nhà nước ký số theo **Luật Giao dịch điện tử 2023** và nghị định về **chữ ký số
chuyên dùng công vụ** do **Ban Cơ yếu Chính phủ** cấp — không phải FPT hay VNPT. Nên "thiếu bảy
nhà cung cấp" (§4.3 #1) **không đọc thành "cần tích hợp bảy CA đó"**: cái cần là **một** đường
tích hợp chữ ký số chuyên dùng + **con dấu cơ quan**. Mã đã chừa sẵn chỗ: `esign_docs.provider`
và dòng `ca` trong `provider_list`.

**(2) Con dấu cơ quan.** Không có trong cả 24 bài Base lẫn mã ta (`grep -i "con dau\|seal"`
trong `esign*.rs` → chỉ ra cụm *"đóng dấu chữ ký"*, tức đóng ảnh chữ ký lên PDF, **không phải
con dấu**). Đây là **chỗ trống của cả hai bên**, và với cơ quan nhà nước thì nó là việc thật:
văn bản phát hành ra ngoài phải có dấu. Ghi vào §7.

---

## 6. "Tôi tưởng là thiếu, kiểm lại thì KHÔNG"

Sáu mục dưới đây tôi đã định viết là ta thiếu. Đọc khai báo thì **đều có** — đúng dạng riêng
của quy tắc 3.

| Tôi định viết | Kiểm lại | Vì sao suýt sai |
|---|---|---|
| *"`esign` không có cơ chế xác thực lại khi ký như `payroll/reauth.rs`"* | **Có, và CHẶT HƠN.** `payroll/reauth.rs:24` cấp giấy phép **sống 10 phút** gắn với phiên đăng nhập; `esign.rs:383` `check_password` đòi mật khẩu **ở TỪNG lượt ký**, không cấp giấy phép nào. Cùng chính sách khoá 5 lần / 15 phút | Tìm chữ `reauth` trong `esign/` → 0 kết quả. Nhưng `esign` **không đặt tên là reauth** — nó gọi thẳng `check_password` trong `sign_inner`, `do_approve`, `batch_sign` |
| *"Hồ sơ trình ký không trao đổi / nêu ý kiến được"* | **Có.** `core_comments.rs:28` liệt `esign_doc` trong `NATIVE`; `EsignDocEntity` không ghi đè `can_comment` nên mặc định bằng `can_view` | Tìm `esign_comments` → 0 kết quả. Bình luận nằm ở bảng `comments` dùng chung với `entity = 'esign_doc'` |
| *"`chat` thiếu tầng bình luận"* | **Cố ý tắt, không phải thiếu.** `chat_conversation` và `chat_message` **có** trong `NATIVE` (`core_comments.rs:28`) nhưng `ChatConversationEntity`/`ChatMessageEntity` ghi đè `can_comment → false` (`chat.rs:1526`, `chat.rs:1540`) — một luồng chat **đã là** chỗ trao đổi, bình luận chồng lên nó là thừa | Thấy `chat_*` trong danh sách 31 thực thể rồi mừng; đọc tiếp mới thấy bị tắt |
| *"Không đóng được chữ ký lên PDF — mô-đun ghi là nợ kỹ thuật"* | **ĐÃ LÀM.** Chú thích đầu `esign.rs:15–18` nói *"chưa có thư viện PDF trong Rust… COPY NGUYÊN byte tệp cũ (`stamped: false`)"* — **chú thích đã CŨ**. Thực tế `esign/pdf.rs` 1.122 dòng + 4 tệp con; `esign.rs:1279` trả `"stamped": true`; `esign/tests.rs:126` khẳng định *"ký thật (E1) đóng chữ ký lên PDF → stamped=true"* | **Đọc chú thích thay vì đọc mã.** Đúng kiểu sai số 3 và số 4 trong bảng sáu lần sai |
| *"Mặt chữ ký của ta sơ sài hơn Base (Base cho chọn chỉ-ảnh / ảnh-và-chữ)"* | **Ta nhiều hơn.** `ext.rs:19–20`: 5 công tắc hiển thị + 5 định dạng ngày + màu, có cả **mặc định toàn cơ quan** và **cho phép/cấm cá nhân đổi** (`allow_personal`) | Base có 2 lựa chọn, ta có 7 trường — đếm bài hướng dẫn thì Base "có bài riêng", ta không |
| *"Tệp đang trình ký không thật sự khoá xoá — chỉ là cờ hiển thị"* | **Khoá thật, với MỌI người.** Xem §8 | Thấy `mark()` gắn cờ `sign_locked` cho giao diện rồi tưởng chỉ có thế |

---

## 7. Việc tiếp (ghi nhận, CHƯA LÀM)

Xếp theo mức đáng làm với một cơ quan nhà nước, **không tự làm**.

1. **Chữ ký số chuyên dùng công vụ + con dấu cơ quan.** Việc lớn nhất và là việc *thật*, không
   phải "bù cho bằng Base". Văn bản phát hành ra ngoài phải có dấu; chữ ký nội bộ xác thực bằng
   mật khẩu chỉ có giá trị trong nội bộ — chính `ext.rs:325` `disclaimer` đã nói thế.
   Chỗ chừa sẵn: `esign_docs.provider`, dòng `ca` trong `provider_list`.
2. **Luồng ký trộn cấp** (§4.3 #2). Hình dạng dữ liệu đã đỡ được — `esign_signers.step` là số
   nguyên; chỉ cần `create` **nhận `step` từ client** thay vì suy ra, cộng kiểm tính liên tục.
   Đổi một dòng dữ liệu, nhưng là **đổi hợp đồng API** ⇒ phải qua cổng đối chiếu Node↔Rust.
3. **Người xác nhận mặc định theo người ký** (§4.3 #3) — cơ quan có người soát thể thức cố định
   thì đây là việc lặp lại mỗi ngày.
4. **Trạng thái "đóng kênh" cho `chat`** (§3.3 #3) — kênh của một dự án đã xong: đóng để còn tra
   cứu, không xoá. Giống hệt mục thiếu số 3 của [DOI-CHIEU-INSIDE.md](DOI-CHIEU-INSIDE.md) §2.3
   (`news_channels` cũng không có cờ đóng) ⇒ **một việc chung cho cả hai phân hệ**, không phải hai.
5. **Tách bốn công tắc phân quyền kênh** (§3.3 #4) — nay ghim tin và tạo chủ đề dính chung
   `admin_only_post` với quyền đăng tin.
6. **Chặn chat theo từng tài khoản** (§3.3 #6) — cần một quyền `chat.use` (hiện `seed_perms` chỉ
   khai `chat.manage_all`).
7. **Tag `@all`** (§3.3 #2) kèm công tắc chỉ-admin.
8. **Gọi video call** (§3.3 #1) — ghi nhận, nhưng cơ quan đã có kênh họp riêng; mức thấp nhất.
9. **Sửa chú thích đầu `esign.rs:15–18`** — đang nói sai về chính mã của mình (xem §6). Chú thích
   sai là thứ khiến phiên sau kết luận sai; đây là **việc rẻ nhất và nên làm sớm nhất**.

---

## 8. Điểm soi kỹ nhất: *"tệp đang trình ký khoá xoá kể cả admin"*

[`CLAUDE.md:15`](../../../CLAUDE.md) đặt ra ràng buộc này. **Kiểm: đúng, và chặt hơn câu chữ.**

**Khoá do MÁY CHỦ ghi, không tin trình duyệt.** `drive_sign.rs:2–3`: *"không tin `source_type`
do trình duyệt gửi lên Ký điện tử, nếu không ai cũng khoá được tệp của người khác"*. Liên kết chỉ
sinh ra trong `drive.rs:2857` `send_to_esign`, và `locks` đặt bằng `access.level >= EDIT` — chỉ
người có quyền Sửa tệp gốc mới khoá được nó.

**Khoá có thời hạn tự nhiên.** `drive_sign.rs:11` — chỉ khoá khi hồ sơ ký `status = 'pending'`.
Ký xong hoặc thu hồi thì tệp tự mở. Kiểm chứng trong test
`khoa_chi_khi_ho_so_con_cho_ky_va_an_tieu_de_voi_nguoi_ngoai`: đặt `status = 'completed'` →
`locked_files` rỗng.

**Khoá ba đường, không chỉ xoá:**

| Đường | Mã | Thông báo |
|---|---|---|
| Xoá (vào thùng rác) | `drive.rs:2549–2560` `trash_items` | *"Tệp … đã khóa để trình ký, không xóa được"* |
| Sửa / thay phiên bản | `drive.rs:2447` `refuse_signing`, gọi ở 3 chỗ (2457, 2487, 3032) | *"Tệp đã khóa để trình ký, không sửa hay thay phiên bản được"* |
| Xuất / tải cả thư mục | `drive/export.rs:74`, `:96` | bỏ tệp bị khoá ra khỏi gói |

**Chặt hơn câu chữ ở ba chỗ:**

1. **Khoá cả THƯ MỤC chứa nó, sâu bao nhiêu cấp cũng được.** `drive.rs:2556–2560` dựng
   `descendant_folder_ids` rồi kiểm mọi tệp bên trong → *"Thư mục … có tệp đã khóa để trình ký,
   không xóa được"*. Không xoá vòng ngoài để lách được.
2. **Kiểm TẤT CẢ trước khi ghi BẤT CỨ GÌ.** Chú thích `drive.rs:2548` nói thẳng. Xoá 500 mục mà
   mục thứ 500 bị khoá thì **không mục nào** bị xoá.
3. **Không cấp ngoại lệ cho quản trị ở đâu cả.** `locked_files()` (`drive_sign.rs:22`) trả thẳng
   tập id, không nhận tham số `User`, không đọc quyền — **không có chỗ để viết ngoại lệ admin**.
   Chú thích ghi: *"khóa với MỌI người, kể cả quản trị"*.

**Và `esign` còn đi xa hơn:** module **không có route xoá** hồ sơ hay phiên bản nào — chỉ
"thu hồi" đổi trạng thái `voided`, giữ nguyên lịch sử (`esign.rs:9–13`). `can_attach` của cả
`EsignDocEntity` lẫn `EsignSigEntity` **luôn false** (`esign.rs:1477`, `:1488`) — tệp do hệ thống
tạo khi ký, **không ai, kể cả admin, đính hay xoá tay**.

So với Base: Base cho **xoá** file trình ký khi chưa ai ký (*"chỉ Người tạo file có thể xóa"*).
Ta **không cho xoá bao giờ**. Đây là chỗ ta **cố ý khác**, đúng nếp lưu trữ hồ sơ nhà nước —
không phải chỗ thiếu.
