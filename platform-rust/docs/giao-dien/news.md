# Giao diện `news` — Bảng tin – Tri thức : đối chiếu cũ ↔ `/ui` ↔ API

> Tệp cũ: public/js/modules/news.js (1199 dòng) · Tệp mới: platform-rust/web/src/views/NewsView.vue (1339 dòng, không có thư mục con) · Ngày lập: 24/12/2026

## 1. Tóm tắt
- Số chức năng (dòng bảng mục 2): 100 · `/ui` đã Có: 12 · Một phần: 39 · Thiếu: 49 → mức phủ ≈ 32% (Có = 1, Một phần = 0,5)
- **Không có bình luận** ở bất kỳ đâu (bài viết, bài tri thức) và **không gửi được câu trả lời** cho câu hỏi — diễn đàn hỏi – đáp chỉ đọc được.
- **Danh sách chỉ tải trang đầu, lọc trên trình duyệt**: `/ui` gọi `GET /api/news` không tham số (không `tab`, `page`, `q`, `status`…), nên không có 6 thẻ theo loại kèm số chưa đọc, không phân trang, không lọc nháp/chờ duyệt/đã lưu/chưa đọc.
- **Biểu mẫu đăng bài quá mỏng**: thiếu đối tượng nhận (phòng/cá nhân/vai trò), ghim, "quan trọng – yêu cầu xác nhận đã đọc", tắt bình luận, lưu nháp, hẹn giờ đăng, đính kèm tệp/ảnh, toàn bộ tùy chọn bình chọn và sự kiện.
- **Nội dung có định dạng bị phá**: trang Đơn vị và bài tri thức lưu HTML, `/ui` hiển thị bằng `stripHtml` và sửa bằng ô văn bản thuần → lưu lại là mất định dạng.
- Thiếu hẳn: thống kê đã đọc + nhắc người chưa đọc, người đã xem, xét sáng kiến, báo cáo tương tác + xuất Excel, khối bên phải (sự kiện sắp tới, bình chọn chờ bạn, sinh nhật, thành viên mới), thêm tài liệu thư viện, quản lý chuyên mục tri thức.
- Lỗi thấy ngay: bảng xếp hạng dùng cột `points` nhưng máy chủ trả `score` (cột Điểm trống); bảng chuyên mục có cột `slug`/`status` không tồn tại; tạo kênh không chọn thành viên; khôi phục thùng rác gọi sai tuyến với bài tri thức/tài liệu.

## 2. Bảng chức năng (theo giao diện cũ)

Quy ước: mọi đường dẫn dưới đây là tuyến Rust thật trong `platform-rust/crates/platform-web/src/news.rs` (+ `news/posts.rs`, `inside.rs`, `extra.rs`, `kb.rs`), trừ chỗ ghi "Node (proxy)".

| # | Nhóm / màn hình | Chức năng (người dùng làm được gì) | API (METHOD đường-dẫn) | `/ui` | Ghi chú cho người dựng |
|---|---|---|---|---|---|
| 1 | Khung | Thanh phụ 3 khu: Bảng tin / Kho tri thức / Đơn vị, mỗi khu có địa chỉ riêng (`/news`, `/news/kb`, `/news/unit`) | — | **Một phần** — gộp thành 9 thẻ ngang trong một trang, không có địa chỉ riêng cho từng khu/bài | Nên có route con để dán liên kết bài vào tin nhắn, thông báo (thông báo hệ thống trỏ tới `/news/{id}`). |
| 2 | Danh sách | 6 thẻ theo loại: Bảng tin, Thông báo, Sự kiện, Bình chọn, Hỏi – đáp, Sáng kiến – Góp ý; mỗi thẻ có số chưa đọc | GET /api/news/counts · GET /api/news?tab=feed\|announce\|events\|polls\|qa\|ideas | **Thiếu** — chỉ có ô chọn "loại bài" lọc trên trình duyệt | `counts` trả số theo khóa thẻ + `unconfirmed`. Nút "Đăng" đổi theo thẻ (Đăng bài / Đăng thông báo / Tạo sự kiện / Tạo bình chọn / Đặt câu hỏi / Gửi sáng kiến). |
| 3 | Danh sách | Thẻ bài viết: hàng nhãn, ảnh bìa, tiêu đề, trích đoạn, tác giả + thời gian tương đối, số thích / bình luận / tệp / người xem; viền trái khi chưa đọc | GET /api/news | **Một phần** — bảng 4 cột (tiêu đề, ngày, thích, trạng thái) | Trường: `type, pinned, important, category_name/color, channel_name, status, review_status, scheduled, publish_at, unread, confirmed_at, saved, topic_name, bounty, cover_file_id, excerpt, like_count, liked, comment_count, file_count, viewer_count, idea_status, resolved, poll{}, event{}`. Ảnh bìa: `/api/files/{cover_file_id}?inline=1`. |
| 4 | Danh sách | Phân trang 15 bài/trang, hiện tổng số bài | GET /api/news?page=&size= | **Thiếu** — chỉ lấy trang đầu | Trả `{items,total,page,size}`. |
| 5 | Danh sách | Tìm theo tiêu đề, nội dung (máy chủ) | GET /api/news?q= | **Một phần** — lọc trong số bài đã tải | |
| 6 | Danh sách | Lọc chuyên mục; lọc loại bài | GET /api/news?category_id=&type= | **Một phần** — lọc trên trình duyệt | Trong kênh, loại bài cho phép: post, announcement, poll, event, question. |
| 7 | Danh sách | Lọc trạng thái: Đã đăng / Nháp của tôi / Chờ duyệt của tôi / Hẹn giờ đăng / Đã ẩn | GET /api/news?status=draft\|review\|scheduled\|hidden | **Thiếu** | Không có bộ lọc này thì tác giả không tìm lại được bản nháp, bài bị trả lại. |
| 8 | Danh sách | Ô đánh dấu: Chưa đọc · Quan trọng chưa xác nhận · Bài của tôi · Đã lưu | GET /api/news?unread=1&unconfirmed=1&mine=1&saved=1 | **Thiếu** | `unconfirmed` chỉ hiện ở thẻ Bảng tin/Thông báo. |
| 9 | Danh sách | Thẻ Hỏi – đáp: lọc chủ đề, đang theo dõi, đã gắn sao, có điểm thưởng, đã/chưa giải đáp | GET /api/news?tab=qa&topic_id=&following=1&starred=1&bounty=1&resolved=0\|1 | **Thiếu** | |
| 10 | Danh sách | Thẻ Sáng kiến: lọc theo trạng thái xét (Mới / Đang xem xét / Được áp dụng / Không áp dụng) | GET /api/news?tab=ideas&idea_status= | **Thiếu** | |
| 11 | Danh sách | Dải cảnh báo "Bạn có N thông báo quan trọng chưa xác nhận đã đọc" + nút Xem ngay | GET /api/news/counts (`unconfirmed`) | **Thiếu** | |
| 12 | Danh sách | Đánh dấu đã đọc hết các bài trong thẻ đang mở | POST /api/news/read-all `{tab}` | **Một phần** — gọi không kèm `tab` | Trả `{count}` để báo "Đã đánh dấu N bài". |
| 13 | Danh sách | Tóm tắt bình chọn ngay trong thẻ bài (4 lựa chọn đầu + thanh %, số người chọn, hạn, nhãn "Chưa bình chọn") | trong `items[].poll` | **Thiếu** | `poll.show_results, options[].{label,count,pct,mine}, voter_count, voted, open, multi, anonymous, deadline`. |
| 14 | Danh sách | Tóm tắt sự kiện trong thẻ bài (thời gian, địa điểm, số người tham gia, đăng ký của tôi) | trong `items[].event` | **Thiếu** | `event.{start_at,end_at,location,rsvp_enabled,counts.going,my_rsvp,can_rsvp}`. |
| 15 | Khối bên phải | "Về đơn vị": liên kết tới các trang Đơn vị, nhãn "Mới cập nhật" (trong 7 ngày) | GET /api/news/pages | **Thiếu** (có thẻ "Trang đơn vị" riêng) | |
| 16 | Khối bên phải | "Kênh của tôi": Bảng tin chung + từng kênh, số chưa đọc mỗi kênh; nút tạo kênh, nút quản lý kênh | GET /api/news/sidebar (`channels[], can_create_channel`) | **Một phần** — có thẻ "Kênh nội bộ" dạng bảng, không có số chưa đọc | Nút tạo: `can_create_channel`; nút quản lý: quyền `news.manage`. |
| 17 | Khối bên phải | Sự kiện sắp tới (ô ngày/tháng, giờ, địa điểm, đăng ký của tôi) | GET /api/news/sidebar (`events[]`) | **Thiếu** | |
| 18 | Khối bên phải | Bình chọn chờ bạn (tiêu đề, hạn) | GET /api/news/sidebar (`polls[]`) | **Thiếu** | |
| 19 | Khối bên phải | Sinh nhật sắp tới (chỉ ngày/tháng) + ô "Không hiện sinh nhật của tôi" | GET /api/news/sidebar (`birthdays[], birthday_days, prefs`) · PUT /api/news/prefs `{hide_birthday}` | **Thiếu** | Tuyệt đối không hiện năm sinh. |
| 20 | Khối bên phải | Thành viên mới trong 30 ngày | GET /api/news/sidebar (`new_members[], new_member_count`) | **Thiếu** | |
| 21 | Soạn bài | Đăng bài: chọn loại, tiêu đề, nội dung | POST /api/news | **Có** | Loại hiện ra theo quyền: câu hỏi/sáng kiến/bình chọn ai cũng đăng được; tin, thông báo, sự kiện cần `news.post` hoặc `news.manage` (máy chủ kiểm lại, 403 thì báo). Trong kênh: thành viên đăng được, thông báo cần quyền đăng hoặc là quản lý kênh. |
| 22 | Soạn bài | Chọn nơi đăng (Bảng tin chung hoặc kênh mình là thành viên) và chuyên mục; hiện ghi chú "bật duyệt trước khi đăng" | GET /api/news/channels · GET /api/news/categories | **Một phần** — có 2 ô chọn, không lọc `is_member`, không có ghi chú duyệt | `review_required` trên chuyên mục/kênh → bài chuyển trạng thái `review`. |
| 23 | Soạn bài | Đối tượng nhận: toàn cơ quan, hoặc chọn phòng + cá nhân + vai trò | body `audience, dept_ids[], user_ids[], role_codes[]` · GET /api/news/roles · danh bạ: /api/directory/* Node (proxy) | **Thiếu** | Đăng trong kênh thì ẩn khối này (kênh quyết định người xem). |
| 24 | Soạn bài | Ghim lên đầu · Quan trọng (yêu cầu xác nhận đã đọc) · Cho phép bình luận | body `pinned, important, allow_comments` | **Thiếu** | Ghim/quan trọng chỉ cho người có `news.post`/`news.manage`; "quan trọng" chỉ áp dụng loại thông báo và tin. |
| 25 | Soạn bài | Trạng thái Đăng / Lưu nháp / Ẩn bài + hẹn giờ đăng | body `status, publish_at` | **Thiếu** | Phản hồi có `review`, `status`, `scheduled` → báo đúng "Đã gửi duyệt / Đã lưu nháp / Đã hẹn giờ / Đã đăng". |
| 26 | Soạn bài | Đính kèm tệp, ảnh (ảnh đầu tiên làm ảnh bìa) | tải lên: /api/files Node (proxy) → body `file_ids[]` | **Thiếu** | |
| 27 | Soạn bài | Bình chọn: danh sách lựa chọn (2–30), chọn nhiều + số tối đa, ẩn danh, cho đổi lựa chọn, cách hiện kết quả (luôn / sau khi chọn / khi kết thúc), hạn | body `poll{options[],multi,max_choices,anonymous,allow_change,results,deadline}` | **Một phần** — chỉ nhập danh sách lựa chọn | Khi đã có phiếu (`poll.voter_count>0`) khóa sửa lựa chọn và cách chọn. |
| 28 | Soạn bài | Sự kiện: bắt đầu/kết thúc, địa điểm, đơn vị tổ chức, người tổ chức, bật đăng ký tham dự, hạn đăng ký, số người tối đa, nhắc trước (15 phút … 2 ngày) | body `event{start_at,end_at,location,organizer,organizer_user_id,rsvp_enabled,rsvp_deadline,capacity,remind_minutes}` | **Một phần** — chỉ có bắt đầu + địa điểm | |
| 29 | Soạn bài | Câu hỏi: chọn chủ đề, treo điểm thưởng (theo số dư) | body `qa_topic_id, bounty` · GET /api/news/qa/topics · GET /api/news/points/me (`balance,max_bounty`) | **Một phần** — có chủ đề, thiếu điểm thưởng | |
| 30 | Soạn bài | Sửa bài (giữ nguyên loại; nạp lại đủ trường) | PUT /api/news/{id} | **Một phần** — chỉ sửa được vài trường; nội dung bị `stripHtml` trước khi nạp | Chỉ hiện khi `perm.edit`. Bài đang chờ duyệt sửa xong vẫn chờ duyệt (`review:true`). |
| 31 | Chi tiết | Trang chi tiết bài: đường dẫn (Bảng tin › thẻ/kênh), tiêu đề, nhãn, nội dung (tự nhận liên kết, @nhắc tên), khối thông tin bên phải (loại, kênh, chuyên mục, người đăng, đối tượng nhận, trạng thái, thời gian, số bình luận, số người xem) | GET /api/news/{id} | **Một phần** — ngăn kéo: tiêu đề, loại, tác giả, nội dung thô | `dept_names[], user_names[], role_names[], channel{}, view_count, viewer_count, updated_at`. 403/404 (bài trong kênh mình không thuộc): hiện trang "không có quyền xem", đừng rơi về dữ liệu dòng như hiện nay. |
| 32 | Chi tiết | Ảnh đính kèm hiện dạng lưới (bấm mở to), danh sách tệp tải về, xóa tệp khi có quyền sửa | `files[]` · GET /api/files/{id}?inline=1 · DELETE /api/files/{id} — Node (proxy) | **Thiếu** | |
| 33 | Chi tiết | Thích / bỏ thích | POST · DELETE /api/news/{id}/like | **Có** | Ẩn khi `perm.like=false` (bài chưa đăng). |
| 34 | Chi tiết | Xem danh sách người đã thích | GET /api/news/{id}/likes | **Thiếu** | |
| 35 | Chi tiết | Bài quan trọng: dải nhắc + nút "Xác nhận đã đọc", hiện thời điểm đã xác nhận | POST /api/news/{id}/confirm | **Một phần** — nút hiện với mọi bài, gọi `/read {confirm:true}`, không theo `perm.confirm` | Chỉ hiện khi `perm.confirm && !confirmed_at`. Mở bài tự đánh dấu đã đọc (`POST /api/news/{id}/read` nếu cần). |
| 36 | Chi tiết | Thống kê đã đọc: 2 thanh tiến độ (đã đọc, đã xác nhận), lọc Tất cả/Đã đọc/Chưa đọc/Đã xác nhận/Chưa xác nhận, bảng người – phòng – thời điểm | GET /api/news/{id}/reads | **Thiếu** | Chỉ khi `perm.stats` và bài đang hiển thị. Chi tiết bài đã kèm `read_stats{total,read,confirmed}` để vẽ khối "Tình hình đọc". |
| 37 | Chi tiết | Nhắc người chưa đọc / chưa xác nhận | POST /api/news/{id}/remind | **Thiếu** | Trả `{count}`. |
| 38 | Chi tiết | Danh sách người đã xem (lần đầu, gần nhất, số lần) | GET /api/news/{id}/viewers | **Thiếu** | Chỉ khi `perm.viewers`. |
| 39 | Chi tiết | Lưu bài để xem lại / bỏ lưu | POST /api/news/{id}/save `{saved}` | **Thiếu** | |
| 40 | Chi tiết | Bình luận dưới bài (kèm tệp, @nhắc), tắt khi bài không mở bình luận | GET/POST /api/comments?entity=news_post&entity_id= — Node (proxy) | **Thiếu** | Cho gửi khi `perm.comment`. |
| 41 | Chi tiết | Ghim / bỏ ghim | POST /api/news/{id}/pin `{pinned}` | **Có** | `perm.pin`. |
| 42 | Chi tiết | Đăng ngay (bài nháp/hẹn giờ) · Ẩn bài đang đăng | POST /api/news/{id}/status `{status}` | **Thiếu** | |
| 43 | Chi tiết | Sao chép liên kết bài | — | **Thiếu** | Cần route riêng cho từng bài. |
| 44 | Chi tiết | Xóa bài (vào thùng rác 30 ngày; báo hoàn điểm treo nếu có) | DELETE /api/news/{id} | **Có** | `perm.delete`. |
| 45 | Chi tiết | Dải trạng thái duyệt: "đang chờ duyệt", "bị trả lại bởi … kèm ý kiến", "đã duyệt bởi …" | trường `status, review_status, review{}, submitted_at, reviewed_by_name, reviewed_at, review_note` | **Thiếu** | Tác giả cần thấy ý kiến trả lại để sửa. |
| 46 | Chi tiết | Duyệt (ý kiến tùy chọn) / Trả lại (ý kiến bắt buộc) | POST /api/news/{id}/review `{action:approve\|return, note}` | **Có** (duyệt không có ô ý kiến) | `perm.review_post`. |
| 47 | Bình chọn | Gửi bình chọn / đổi lựa chọn (kiểm số tối đa) | POST /api/news/{id}/poll/vote `{option_ids[]}` | **Có** | `poll.can_vote`; hiện quy tắc (chọn một/nhiều, ẩn danh, được đổi). |
| 48 | Bình chọn | Rút lại bình chọn | DELETE /api/news/{id}/poll/vote | **Có** (thiếu hỏi xác nhận) | Chỉ khi `voted && allow_change && open`. |
| 49 | Bình chọn | Đóng bình chọn · Mở lại kèm hạn mới | POST /api/news/{id}/poll/close · POST /api/news/{id}/poll/reopen `{deadline}` | **Một phần** — mở lại không hỏi hạn mới | `poll.can_close`, `poll.can_reopen`; hiện "đã đóng lúc … bởi …". |
| 50 | Bình chọn | Xem ai chọn từng lựa chọn (khi không ẩn danh) | `poll.options[].voter_ids` | **Thiếu** | |
| 51 | Bình chọn | Xuất Excel kết quả bình chọn | GET /api/news/{id}/poll/export | **Thiếu** | `perm.export`. |
| 52 | Sự kiện | Thẻ sự kiện: trạng thái (sắp/đang/đã kết thúc/đã hủy), thời gian, địa điểm, đơn vị + người tổ chức, hạn đăng ký, sức chứa ("Đã đủ"), nhắc trước, lý do hủy | `event{state,organizer,organizer_user_id,rsvp_deadline,capacity,full,remind_minutes,cancelled_at,cancel_reason,going_ids}` | **Một phần** — có bắt đầu, kết thúc, địa điểm, số đăng ký | |
| 53 | Sự kiện | Đăng ký Tham gia / Có thể / Không tham gia (khóa "Tham gia" khi đủ chỗ) | POST /api/news/{id}/event/rsvp `{status}` | **Có** | `event.can_rsvp`. |
| 54 | Sự kiện | Danh sách người đăng ký theo 3 nhóm (họ tên, phòng, thời điểm, ghi chú) | GET /api/news/{id}/attendees | **Thiếu** | |
| 55 | Sự kiện | Hủy sự kiện kèm lý do (gửi tới người đã đăng ký) | POST /api/news/{id}/event/cancel `{reason}` | **Thiếu** | `event.can_cancel`. |
| 56 | Sự kiện | Xuất Excel người tham dự | GET /api/news/{id}/attendees/export | **Thiếu** | `perm.export`. |
| 57 | Hỏi – đáp | Danh sách câu trả lời (được chấp nhận và nhiều điểm lên trước), nhãn "Chuyên gia", tệp kèm | GET /api/news/{id}/answers | **Một phần** — có tên, nội dung, điểm | `answers[].{score,my_vote,can_vote,expert,accepted,files[]}`. |
| 58 | Hỏi – đáp | Viết và gửi câu trả lời | POST /api/comments `{entity:'news_post',entity_id,body}` — Node (proxy) | **Thiếu** | Câu trả lời chính là bình luận của bài loại câu hỏi. |
| 59 | Hỏi – đáp | Bình chọn câu trả lời: ủng hộ / không ủng hộ / bỏ phiếu | POST /api/news/{id}/answers/{aid}/vote `{value:1\|-1\|0}` | **Một phần** — chỉ có "+1", không theo `can_vote`/`my_vote` | |
| 60 | Hỏi – đáp | Chấp nhận câu trả lời · bỏ chọn | POST /api/news/{id}/accept `{comment_id \| null}` | **Một phần** — thiếu bỏ chọn, không hiện khối "câu trả lời được chấp nhận" | `perm.accept`; chi tiết bài có `accepted_comment{}`. |
| 61 | Hỏi – đáp | Đánh dấu đã giải đáp / mở lại câu hỏi | POST /api/news/{id}/resolve `{resolved}` | **Thiếu** | |
| 62 | Hỏi – đáp | Gắn sao câu hỏi (kèm số sao) · Theo dõi để nhận báo khi có trả lời | POST /api/news/{id}/star · POST /api/news/{id}/follow `{follow}` | **Thiếu** | `perm.star`; trường `starred, star_count, following`. |
| 63 | Hỏi – đáp | Hiện chủ đề + chuyên gia của chủ đề + điểm thưởng treo / đã trao cho ai | `topic{id,name,expert_ids}, bounty, bounty_awarded_name` | **Thiếu** | |
| 64 | Hỏi – đáp | "Đánh dấu tri thức": đúc kết câu hỏi thành bài tri thức nháp rồi mở bài đó | POST /api/news/{id}/to-kb | **Một phần** — tạo được nhưng không mở bài, không hiện liên kết khi đã có `kb_article` | `perm.to_kb`. |
| 65 | Sáng kiến | Tiến trình xét 3 bước + người xét, kết luận, ngày áp dụng, hiệu quả, lịch sử xét | `idea_status, idea_note, idea_effect, applied_at, idea_decided_by_name, idea_history[]` | **Thiếu** | |
| 66 | Sáng kiến | Xét sáng kiến: đổi trạng thái, ngày áp dụng, ý kiến, hiệu quả | POST /api/news/{id}/idea-status `{status,applied_at,note,effect}` | **Thiếu** | `perm.review` (người quản lý Bảng tin hoặc lãnh đạo). |
| 67 | Kênh | Trang kênh: tên, mô tả, dải ảnh đại diện thành viên, bảng tin riêng của kênh, nút "Đăng trong kênh" | GET /api/news/channels/{cid} · GET /api/news?channel_id= | **Một phần** — ngăn kéo 3 dòng + lọc `channel_id` trên trình duyệt (bài kênh có thể không nằm trong dữ liệu đã tải — cần kiểm) | Không phải thành viên: máy chủ trả lỗi → hiện trang khóa kèm thông điệp. |
| 68 | Kênh | Tạo/sửa kênh: tên, mô tả, **thành viên**, người quản lý kênh, bật duyệt bài, người duyệt | POST /api/news/channels · PUT /api/news/channels/{cid} (`member_ids, owner_ids, review_required, reviewer_ids`) | **Một phần** — chỉ tên + mô tả (kênh tạo ra không có thành viên nào ngoài người tạo) | Nút sửa theo `can_manage`. |
| 69 | Kênh | Bảng quản lý mọi kênh (thành viên, vai trò của tôi, xem/sửa/xóa) | GET /api/news/channels | **Có** | Cột: `member_count, is_member, my_role, can_manage`. Nhãn "Công khai" hiện nay sai — không là thành viên thì ghi "Không là thành viên". |
| 70 | Kênh | Xóa kênh (có hỏi xác nhận) | DELETE /api/news/channels/{cid} | **Một phần** — xóa ngay không hỏi | |
| 71 | Kênh | Rời kênh | POST /api/news/channels/{cid}/leave | **Có** | Ẩn với chủ kênh (`owner_id` = mình). |
| 72 | Duyệt bài | Hàng chờ duyệt: bảng bài – nơi đăng – tác giả – gửi lúc – hẹn đăng; Duyệt/Trả lại ngay trên dòng; nút "Chờ duyệt N" ở đầu trang | GET /api/news/review/queue · GET /api/news/review/count | **Một phần** — có thẻ + bộ đếm, phải mở từng bài mới duyệt được | |
| 73 | Thùng rác | Danh sách đã xóa (bài viết, bài tri thức, tài liệu thư viện): loại, tác giả, người xóa, còn bao nhiêu ngày | GET /api/news/trash (`items[].{kind,id,title,type_name,days_left}, trash_days`) | **Một phần** — hiện như danh sách bài, không có loại/ngày còn lại | |
| 74 | Thùng rác | Khôi phục | POST /api/news/trash/{kind}/{id}/restore | **Một phần** — gọi `/api/news/{id}/restore` (chỉ đúng với bài viết) | Dùng `kind` của từng dòng. |
| 75 | Thùng rác | Xóa vĩnh viễn (hỏi xác nhận) | DELETE /api/news/trash/{kind}/{id} | **Thiếu** | |
| 76 | Chuyên mục | Quản lý chuyên mục: tên, mô tả, màu, thứ tự, bật duyệt trước khi đăng, người duyệt; cột số bài; xóa | GET/POST /api/news/categories · PUT/DELETE /api/news/categories/{cid} | **Một phần** — chỉ tên; bảng có cột `slug`/`status` không tồn tại | Trường thật: `name, description, color, sort_order, review_required, reviewer_ids[], post_count`. Chỉ `news.manage`. |
| 77 | Chủ đề hỏi – đáp | Danh sách chủ đề: mô tả, chuyên gia, số câu hỏi; bấm tên để lọc câu hỏi; Theo dõi/bỏ theo dõi | GET /api/news/qa/topics · POST /api/news/qa/topics/{tid}/follow `{follow}` | **Một phần** — thiếu chuyên gia, không lọc theo chủ đề | |
| 78 | Chủ đề hỏi – đáp | Thêm/sửa/xóa chủ đề (tên, mô tả, chuyên gia trả lời, thứ tự) | POST /api/news/qa/topics · PUT/DELETE /api/news/qa/topics/{tid} | **Một phần** — thiếu chuyên gia, thứ tự, xóa | Quyền `news.manage` hoặc `news.kb`. |
| 79 | Điểm thưởng | "Điểm thưởng của tôi": số dư + bảng biến động (treo, nhận, thu lại, hoàn) | GET /api/news/points/me (`balance, initial, max_bounty, items[]`) | **Một phần** — chỉ hiện số dư | |
| 80 | Xếp hạng | Bảng xếp hạng đóng góp theo tháng/năm, chọn kỳ cụ thể; cột hạng, trả lời được chấp nhận, bình chọn nhận, bài tri thức, điểm thưởng, tổng điểm; chú thích công thức | GET /api/news/leaderboard?period=month\|year&month=&year= (`items[].{rank,user_id,full_name,accepted,votes,kb,bounty,score}, weights, key`) | **Một phần** — cột Điểm đọc `points` (máy chủ trả `score`) nên trống; không chọn được tháng/năm | |
| 81 | Báo cáo | Báo cáo tương tác: lọc từ ngày – đến ngày, chuyên mục, loại; 4 chỉ số; biểu đồ theo ngày/tháng; bài nổi bật; bảng theo chuyên mục; bảng theo bài (phân trang) | GET /api/news/report?from=&to=&category_id=&type=&page= (`totals, byTime, group, featured, byCategory, rows, total`) | **Thiếu** | Quyền `news.report` hoặc `news.manage`; không tính bài trong kênh riêng. |
| 82 | Báo cáo | Xuất Excel báo cáo | GET /api/news/report/export?… | **Thiếu** | |
| 83 | Đơn vị | Xem 4 trang: Thư của lãnh đạo, Giá trị cốt lõi, Nguyên tắc làm việc, Giới thiệu đơn vị (nội dung có định dạng) | GET /api/news/pages · GET /api/news/pages/{key} | **Một phần** — hiện văn bản đã bóc thẻ | `body` là HTML đã được máy chủ làm sạch → hiển thị bằng `v-html`. |
| 84 | Đơn vị | Sửa trang bằng trình soạn có định dạng | PUT /api/news/pages/{key} `{title,body}` | **Một phần** — ô văn bản thuần, lưu là mất định dạng | `can_edit` (quyền `news.pages`). |
| 85 | Kho tri thức | Danh sách bài tri thức dạng thẻ: chuyên mục, nhãn, phiên bản, trích đoạn, tác giả, lượt xem, người theo dõi, tệp; phân trang | GET /api/news/kb?page= | **Một phần** — bảng 3 cột, không phân trang | |
| 86 | Kho tri thức | Tìm toàn văn (kèm đoạn khớp), lọc chuyên mục, Bản nháp, Bài của tôi, Đang theo dõi, theo nhãn | GET /api/news/kb?q=&category_id=&status=draft&mine=1&following=1&tag= | **Một phần** — chỉ lọc chuyên mục; ô tìm không nối vào đâu | `items[].match` là đoạn khớp. |
| 87 | Kho tri thức | Khối "Nhãn phổ biến" (bấm để lọc) | GET /api/news/kb/tags | **Thiếu** | |
| 88 | Kho tri thức | Viết/sửa bài: trình soạn có định dạng, chuyên mục, nhãn, trạng thái, ghi chú thay đổi (vào lịch sử phiên bản), tệp đính kèm | POST /api/news/kb · PUT /api/news/kb/{kid} (`title,body,category_id,tags[],status,note,file_ids[]`) | **Một phần** — ô văn bản thuần (phá định dạng), thiếu nhãn, ghi chú, tệp | Mỗi lần lưu tạo phiên bản mới (`version`). |
| 89 | Kho tri thức | Trang bài tri thức: nội dung định dạng, nhãn, "đúc kết từ câu hỏi …", lượt xem, người theo dõi, tác giả | GET /api/news/kb/{kid} | **Một phần** — ngăn kéo, nội dung bóc thẻ | `source_post{}`, `perm.edit/delete`. |
| 90 | Kho tri thức | Theo dõi / bỏ theo dõi bài | POST /api/news/kb/{kid}/follow `{follow}` | **Có** | |
| 91 | Kho tri thức | Đăng bản nháp bằng một nút | PUT /api/news/kb/{kid} `{status:'published',note}` | **Một phần** — phải mở biểu mẫu sửa | |
| 92 | Kho tri thức | Xóa bài (vào thùng rác) | DELETE /api/news/kb/{kid} | **Có** (thiếu hỏi xác nhận) | |
| 93 | Kho tri thức | Lịch sử phiên bản: xem nội dung một phiên bản, khôi phục thành bản hiện hành | GET /api/news/kb/{kid}/versions/{vid} · POST /api/news/kb/{kid}/versions/{vid}/restore | **Một phần** — chỉ liệt kê 5 phiên bản | |
| 94 | Kho tri thức | Tệp đính kèm và bình luận dưới bài tri thức | /api/files, /api/comments với `entity=news_kb` — Node (proxy) | **Thiếu** | |
| 95 | Kho tri thức | Quản lý chuyên mục tri thức (tên, mô tả, thứ tự, số bài) | GET/POST /api/news/kb/categories · PUT/DELETE /api/news/kb/categories/{tid} | **Thiếu** — chỉ đọc để lọc | Nút theo `can_manage` của `GET /api/news/kb`. |
| 96 | Thư viện | Lưới tài liệu: ảnh bìa hoặc nhãn định dạng, loại, mô tả, ngày ban hành, dung lượng, lượt tải; phân trang | GET /api/news/library?page= | **Một phần** — bảng 3 cột | `items[].{cover_file_id,format,size,download_count,issued_date,match}`. |
| 97 | Thư viện | Tìm theo tên/mô tả/nội dung tệp; lọc loại tài liệu, định dạng (PDF/Word/Excel/PowerPoint) | GET /api/news/library?q=&doc_type=&format= | **Một phần** — chỉ lọc loại | Danh sách loại lấy từ `types[]` của phản hồi. |
| 98 | Thư viện | Tải xuống · Xem PDF ngay trên trình duyệt | GET /api/news/library/{lid}/download[?inline=1] | **Một phần** — chỉ tải | |
| 99 | Thư viện | Thêm/sửa tài liệu: tên, loại, ngày ban hành, mô tả, tệp, ảnh bìa | POST /api/news/library · PUT /api/news/library/{lid} (`file_id, cover_file_id`) · tải lên: /api/files Node (proxy) | **Thiếu** | `can_manage`. |
| 100 | Thư viện | Xóa tài liệu (vào thùng rác) | DELETE /api/news/library/{lid} | **Có** (thiếu hỏi xác nhận) | |

**Tuyến có sẵn mà cả giao diện cũ lẫn `/ui` chưa dùng** (nên tận dụng khi dựng lại): `GET/PUT /api/news/settings` (cấu hình điểm thưởng + danh mục loại tài liệu thư viện, chỉ người quản lý), `GET /api/news/{id}/review-history` (lịch sử duyệt một bài), `POST /api/news/library/{lid}/reindex` (trích chữ lại), `GET /api/news/prefs`, `GET /api/news/{id}/poll`, `DELETE /api/news/{id}/purge`.

## 3. Màn hình và bố cục nên có
1. **Trang Bảng tin** (`/news`): đầu trang có thanh phụ Bảng tin / Kho tri thức / Đơn vị; hàng nút (Chờ duyệt N, Báo cáo, Thùng rác, Chuyên mục, Đã đọc hết, nút Đăng theo thẻ); 6 thẻ theo loại kèm số chưa đọc; bố cục 2 cột — trái: dải cảnh báo chưa xác nhận, thanh lọc, danh sách thẻ bài, phân trang; phải: Về đơn vị, Kênh của tôi, Sự kiện sắp tới, Bình chọn chờ bạn, Sinh nhật, Thành viên mới.
2. **Trang kênh** (`/news?channel=`): cùng bố cục, tiêu đề "Kênh …", dải thành viên, nút Thành viên kênh / Rời kênh / Đăng trong kênh; trạng thái khóa khi không có quyền.
3. **Hộp thoại soạn bài** (cỡ lớn, các khối ẩn/hiện theo loại): Loại – Nơi đăng – Chuyên mục – (Chủ đề, điểm thưởng) – Tiêu đề – Nội dung – khối Bình chọn – khối Sự kiện – khối Đối tượng và tùy chọn – Trạng thái, hẹn giờ – Tệp đính kèm.
4. **Trang chi tiết bài** (`/news/{id}`): 2 cột — trái: dải duyệt, thân bài + ảnh + tệp + dòng thích/xem, thẻ Bình chọn hoặc Sự kiện hoặc khối Hỏi – đáp (câu trả lời được chấp nhận + danh sách câu trả lời + ô trả lời) hoặc tiến trình Sáng kiến, bình luận; phải: bảng thông tin, Tình hình đọc, Lịch sử xét. Hàng nút: Duyệt/Trả lại, Lưu, Sao, Theo dõi, Tri thức, Xuất Excel, Thích, Xác nhận đã đọc, Thống kê, Xét sáng kiến, trình đơn "…" (Sửa, Ghim, Đăng ngay/Ẩn, Nhắc, Người đã xem, Sao chép liên kết, Xóa).
5. **Các hộp thoại phụ**: Thống kê đã đọc, Người đã xem, Người thích, Người đăng ký tham dự, Người chọn lựa chọn, Xét sáng kiến, Mở lại bình chọn, Hủy sự kiện, Chọn câu trả lời.
6. **Hàng chờ duyệt** (`/news/review`), **Thùng rác** (`/news/trash`), **Báo cáo tương tác** (`/news/report`).
7. **Hộp thoại quản trị**: Chuyên mục, Kênh (bảng + biểu mẫu thành viên), Chủ đề hỏi – đáp, Điểm thưởng của tôi.
8. **Kho tri thức** (`/news/kb`): 3 thẻ Bài tri thức / Thư viện tài liệu / Bảng xếp hạng; trang bài tri thức (`/news/kb/{id}`) 2 cột có lịch sử phiên bản, tệp, bình luận; hộp thoại soạn bài có trình soạn định dạng.
9. **Đơn vị** (`/news/unit?key=`): thẻ theo từng trang, thân trang HTML, nút Sửa trang.

## 4. Base / Lark có mà hệ thống CHƯA có (cả máy chủ lẫn giao diện)
| Chức năng | Nguồn (Base app / Lark) | Mức cần | Ghi chú |
|---|---|---|---|
| Thả cảm xúc nhiều loại trên bài (ngoài "thích") | Lark (thiết kế `docs/lark/news.md`) | Thấp | Hiện chỉ có thích. |
| Bình luận nhiều tầng (trả lời lồng nhau) | Lark | Vừa | Bình luận dùng bảng chung, cần kiểm mức hỗ trợ trả lời lồng. |
| Sắp xếp bảng tin theo "nhiều tương tác" | Lark | Thấp | Máy chủ chỉ xếp ghim → mới nhất. |
| Mở/đóng kênh, tắt thông báo riêng cho một bình chọn | Base Inside | Thấp | Tài liệu đối chiếu ghi Base có; tuyến hiện tại không có thao tác này (cần kiểm). |
| Đổi điểm thành quà / hai loại điểm | Base Inside | Thấp | Hệ thống chỉ có một loại điểm thưởng cho hỏi – đáp. |
| Trang "Chào đón" thành viên mới | Base Inside | Thấp | Hiện có 4 trang cố định; có khối "Thành viên mới" thay thế một phần. |
| Trích chữ tệp Word/PDF/PowerPoint trong Thư viện để tìm toàn văn | (ghi chú WAVE 8.2 trong tài liệu đối chiếu) | Vừa | Bản Rust còn thiếu phần trích chữ; tìm theo nội dung tệp có thể chưa ra kết quả. |
| Duyệt tài liệu tri thức theo thư mục | Base Knowledge | Thấp | Kho tri thức hiện là danh sách phẳng theo chuyên mục. |

## 5. Thứ tự làm đề nghị
1. Tách route con (`/news`, `/news/{id}`, `/news/kb`, `/news/kb/{id}`, `/news/unit`, `/news/review`, `/news/trash`, `/news/report`) và đổi danh sách sang gọi máy chủ có `tab`, `page`, `q`, bộ lọc; 6 thẻ + `counts`.
2. Trang chi tiết bài đầy đủ: nội dung, ảnh/tệp, thích, **bình luận**, xác nhận đã đọc đúng `perm.confirm`, lưu bài, dải trạng thái duyệt.
3. Biểu mẫu soạn bài đủ trường: đối tượng nhận, quan trọng, ghim, nháp/hẹn giờ, tệp; rồi khối bình chọn và sự kiện.
4. Hỏi – đáp: gửi câu trả lời, bình chọn ±, chấp nhận/bỏ, đã giải đáp, sao/theo dõi, điểm thưởng.
5. Thống kê đã đọc + nhắc + người đã xem (việc người đăng thông báo cần hằng ngày).
6. Khối bên phải (kênh, sự kiện, bình chọn chờ, sinh nhật, thành viên mới) và trang kênh có quản lý thành viên.
7. Kho tri thức và trang Đơn vị với hiển thị/soạn HTML đúng; phiên bản; chuyên mục tri thức; thư viện có thêm/sửa tài liệu.
8. Duyệt trên dòng, thùng rác đúng `kind` + xóa vĩnh viễn, quản lý chuyên mục đủ trường.
9. Xét sáng kiến, báo cáo tương tác + xuất Excel, bảng xếp hạng đúng trường.
