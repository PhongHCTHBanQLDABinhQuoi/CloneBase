# Đối chiếu Tin nội bộ (Base Inside) ↔ CloneBase `news`

> **Nguồn:** 42 bài hướng dẫn Base Inside (skill `base-assistant`,
> `references/modules/base-inside.md`) + mã CloneBase (`0002_news.sql`, `0034_news_full.sql`,
> `0151_goi5_news_social.sql`, `0003_comments.sql`, `news.rs`, `news/*.rs`, `core_comments.rs`).

> ## ⛔ TÀI LIỆU NÀY SỬA MỤC THIẾU SỐ 1 CỦA TÔI — SAI HOÀN TOÀN
>
> Tôi đã nói với HCTH rằng **"tầng bài đăng + bình luận vắng ở MỌI phân hệ"**, và đặt nó làm
> **việc số 1** trong danh sách. **Sai.**
>
> CloneBase có **tầng bình luận dùng chung từ migration `0003`**:
> [`0003_comments.sql`](../../crates/platform-core/migrations/0003_comments.sql) khai báo bảng
> `comments` **đa hình** — `entity TEXT`, `entity_id INTEGER`, có `idx_comments_entity` —
> và [`core_comments.rs`](../../crates/platform-web/src/core_comments.rs) (395 dòng) phục vụ nó qua
> `/api/comments` (GET, POST) + `/api/comments/{id}` (PUT, DELETE), **đủ CRUD**, quyền 2 lớp
> (xoá: người viết, hoặc admin *và* xem được thực thể; sửa: chỉ người viết *và* còn xem được).
>
> Danh sách `NATIVE` ở [`core_comments.rs:28`](../../crates/platform-web/src/core_comments.rs#L28)
> cho **31 loại thực thể** bình luận được, trong đó có **`workflow_job`** và **`request`** —
> đúng hai thứ tôi bảo HCTH là ta thiếu. Còn có `goal`, `task`, `meeting`, `news_post`, `booking`,
> `doc_incoming`, `doc_outgoing`, `drive_file`, `esign_doc`, `hrm_contract`, `hrm_profile`,
> `ipm_project`, `kpi_evaluation`, `rc_campaign`, `timeoff_request`, `tr_course`, `user`…
>
> **Vì sao tôi sai:** tôi `grep wf_posts|wf_comments` → 0 kết quả, rồi kết luận. Nhưng bình luận
> của phiếu quy trình **không nằm trong bảng `wf_*`** — nó nằm trong bảng `comments` dùng chung với
> `entity = 'workflow_job'`. **Tìm sai tên rồi kết luận là không có.**
>
> **Lần thứ năm trong ngày, vẫn một kiểu lỗi.** Và là lần nặng nhất, vì tôi đã đưa nó lên **đầu**
> danh sách việc trình HCTH.

---

## 1. Base Inside có gì

**Kênh.** Thêm kênh, thêm/xoá thành viên, quyền thành viên/quản lý từng kênh, quyền đăng nội dung
từng kênh, trạng thái kênh mở/đóng, owner quản trị, phân quyền tạo kênh.

**Loại nội dung (11).** Tin tức nội bộ · thông báo · thảo luận · **bình chọn** · sự kiện nội bộ ·
cập nhật nhanh · **giá trị cốt lõi** · **nguyên tắc làm việc** · **thư từ ban lãnh đạo** ·
chia sẻ ý tưởng · chào đón thành viên. Mỗi loại có bài phân quyền tạo riêng.

**Kiểm duyệt.** Duyệt nội dung đang chờ, kiểm duyệt theo phòng ban, **duyệt theo từng kênh**,
phân quyền duyệt tin tức nội bộ.

**Bình luận đóng được** — 4 bài riêng: đóng bình luận Giá trị cốt lõi / Nguyên tắc làm việc /
Thư từ ban lãnh đạo / Tin tức nội bộ.

**Khác.** Ghim bài lên đầu trang · **đặt lịch hẹn lên bài** · nhóm nội dung · tắt thông báo bài
bình chọn · tuỳ chỉnh thông tin công ty · **liên kết Base Reward** · lượt xem bài viết.

---

## 2. CloneBase `news` có gì

**34 bảng `news_*`** qua 3 migration (`0002_news.sql`, `0034_news_full.sql`,
`0151_goi5_news_social.sql`) + 10 tệp mã (`news.rs`, `news/{posts,social,inside,kb,extra,html,text,overview,tests}.rs`).

### 2.1 Khớp gần như một-một với Base Inside

| Base Inside | CloneBase |
|---|---|
| Kênh + thành viên + vai trò | `news_channels` (`visibility`, `owner_id`), `news_channel_members.role` |
| **Duyệt theo từng kênh** | `news_channels.review_required` + **`reviewer_ids`** |
| Lịch sử duyệt | `news_review_history` (`action`, `note`) |
| Ghim bài | `news_posts.pinned` |
| **Đóng bình luận** | `news_posts.allow_comments` |
| **Hẹn giờ lên bài** | `news_posts.publish_at` |
| Nháp / đã đăng / ẩn | `news_posts.status: draft / published / hidden` |
| Loại nội dung | `news_posts.type: announcement / post / question / idea` |
| Bình chọn | `news_polls` + `news_poll_options` + `news_poll_votes` |
| Sự kiện nội bộ | `news_events` + `news_event_rsvps` |
| Giá trị cốt lõi / nguyên tắc / thư lãnh đạo | `news_pages` (trang theo `key`) |
| Nhóm nội dung | `news_categories` |
| Lượt xem | `news_views`, `news_reads` |
| Chia sẻ ý tưởng | `news_posts.type = 'idea'` + `news_idea_history` |
| Tắt thông báo một bài | `news_mutes` |

### 2.2 CloneBase có thêm, Base (theo 42 bài) KHÔNG có

| # | Chức năng | Bằng chứng |
|---|---|---|
| A | **Cơ sở tri thức có phiên bản** | `news_kb_articles`, **`news_kb_versions`**, `news_kb_categories` |
| B | **Cây tri thức BẮT BUỘC XÁC NHẬN ĐÃ ĐỌC** | `news_kb_tree.require_ack` + `news_kb_acks` — quy chế nội bộ bắt cán bộ ký đã đọc |
| C | **Hỏi–đáp có bình chọn câu trả lời và điểm** | `news_qa_topics`, `news_answer_votes`, `news_points` |
| D | **Bài quan trọng yêu cầu xác nhận đã đọc** | `news_posts.important` + `news_reads` |
| E | **Đối tượng xem theo NGƯỜI và theo VAI TRÒ**, không chỉ theo phòng ban | `news_post_users`, `news_post_roles` (Base chỉ có theo phòng ban) |
| F | **Người đọc tự sắp xếp**: lưu, gắn sao, theo dõi, tắt tiếng | `news_saved`, `news_stars`, `news_follows`, `news_mutes` |
| G | **Tuỳ chọn thông báo theo người dùng** | `news_user_prefs` |
| H | **Bình luận phân nhánh** | `news_reply_links` (`comment_id` → `parent_id`) |
| I | **Thư viện tệp của phân hệ** | `news_library` |
| J | **Cảm xúc nhiều loại**, không chỉ "thích" | `news_reactions` (cạnh `news_likes`) |

### 2.3 Base có, CloneBase không có

| # | Thiếu | Base (bằng chứng) |
|---|---|---|
| 1 | **Liên kết ghi nhận & tặng thưởng** | *"Liên kết ghi nhận và tặng thưởng từ Base Reward"* — CloneBase không có phân hệ Reward |
| 2 | **Quyền đăng tách khỏi quyền thành viên** trong từng kênh | *"Cách thiết lập quyền đăng nội dung trong từng kênh"* vs `news_channel_members.role` chỉ `member`/… |
| 3 | **Trạng thái kênh mở/đóng** | *"Cách thay đổi trạng thái kênh (mở/ đóng)"* — `news_channels` có `deleted_at` nhưng không có cờ đóng |
| 4 | Chào đón thành viên mới (tự sinh bài) | *"Cách tạo chào đón thành viên"* |
| 5 | Cập nhật nhanh (loại bài riêng) | *"Cách tạo cập nhật nhanh"* |

---

## 3. Điều rút ra

Đây là phân hệ **khớp Base sát nhất** trong 10 phân hệ đã đo — gần như một-một, và còn đi xa hơn ở
chỗ cơ quan nhà nước cần: **cơ sở tri thức có phiên bản + bắt xác nhận đã đọc** (`news_kb_acks`),
**bài quan trọng yêu cầu xác nhận** (`news_posts.important`), **đối tượng xem theo vai trò**.

Và nó cho thấy một điều về cách tôi đo: tôi đã **đánh giá thấp phân hệ của chính mình năm lần
trong một ngày**, lần nào cũng vì đếm `grep` thay vì đọc khai báo. Không lần nào vì đo thiếu Base.

**Nên sửa cách đo, không phải đo thêm Base.** Quy tắc 3 (*"đọc mã CloneBase trước khi viết ta thiếu
X"*) phải thành: **đọc mã CloneBase trước khi viết bất cứ câu nào về CloneBase** — kể cả câu khen.

---

## 4. Việc tiếp (ghi nhận, chưa làm)

- [ ] **Gắn bình luận vào giao diện Quy trình và Đề xuất.** Tầng dữ liệu **đã có đủ** (`comments` +
      `core_comments.rs`, `workflow_job` và `request` đã nằm trong `NATIVE`). Phải kiểm xem giao
      diện đã gọi `/api/comments` chưa — **đây mới là việc thật**, không phải dựng tầng mới.
- [ ] **Trạng thái kênh mở/đóng** — một cột, rẻ.
- [ ] **Quyền đăng tách khỏi quyền thành viên** trong kênh.
- [ ] Phân hệ `news` **không phát sự kiện tự động hoá nào** — cùng tình trạng với `recruit`.
      **Không sửa `automation.rs` ở phiên này.**
