# Đối chiếu tính năng — nhóm C: module kiểu "văn phòng" (news, chat, meetings, booking, drive, docs, tables)

> Đối chiếu DANH SÁCH tính năng **Base.vn** (từ `base-assistant/references`: base-inside, base-message,
> base-meeting, base-booking, base-drive, base-office + base-knowledge, base-table) với bản **Node**
> (`server/modules/<m>`) và bản **Rust** (`platform-rust/.../src/<m>`). 15/12/2026.
>
> **Node**: Có / Một phần / Thiếu. **Rust**: **Native** (route Rust tự phục vụ) / **Proxy-Node** (route
> rơi fallback `proxy_handler` hoặc khai `any(proxy_handler)` → Node phục vụ) / **Thiếu** (cả hai chưa có).
> Mọi route Rust CHƯA khai trong module đã bật `is_ported` đều tự động Proxy-Node.

## news → Base Inside + Base Knowledge (Node: index.js + inside.js + extra.js; Rust: news.rs)
| Nhóm | Tính năng (Base) | Node | Rust | Ghi chú |
|---|---|---|---|---|
| Bài viết | Tạo/sửa/xóa bài: thông báo, tin tức nội bộ, thảo luận, ý tưởng, cập nhật nhanh | Có | **Native** | `/api/news`, `/{id}` CRUD |
| Bài viết | Ghim bài; đánh dấu quan trọng; đặt lịch hẹn lên bài (publish_at) | Có | **Native** | `/{id}/pin`, publish_at |
| Chuyên mục | Nhóm nội dung / chuyên mục tin tức (categories) | Có | **Native** | `/categories` CRUD |
| Tương tác | Thích (like); bình luận; đóng bình luận | Có | **Một phần (like native)** | like native; comment chung bảng `comments` → proxy |
| Tương tác | Xác nhận đã đọc; danh sách đã đọc; nhắc đọc; lượt xem (viewers) | Có | **Proxy-Node** | `/{id}/confirm,reads,remind,viewers` chưa native |
| Tương tác | Lưu (save) / đánh dấu sao (star) / theo dõi (follow) bài | Có | **Proxy-Node** | extra.js |
| Kênh | Tạo kênh, thêm/xóa thành viên, rời kênh, mở/đóng kênh, quyền đăng/quản lý | Có | **Proxy-Node** | inside.js `/channels*` — Rust chưa port |
| Bình chọn | Tạo poll, vote, đóng/mở lại, tắt thông báo, xuất kết quả | Có | **Proxy-Node** | inside.js + extra.js export |
| Sự kiện | Sự kiện nội bộ, RSVP, danh sách tham dự, hủy, xuất | Có | **Proxy-Node** | inside.js `/{id}/event*` |
| Kiểm duyệt | Hàng chờ duyệt, duyệt/kiểm duyệt nội dung theo kênh/phòng ban, lịch sử duyệt | Có | **Proxy-Node** | extra.js `/review*` |
| Trang công ty | Giá trị cốt lõi, Thư ban lãnh đạo (CEO letter), Nguyên tắc làm việc, Chào đón | Có | **Proxy-Node** | extra.js `/pages/:key` |
| Hỏi-đáp (Q&A) | Chủ đề hỏi-đáp, trả lời, vote câu trả lời, chấp thuận | Có | **Proxy-Node** | extra.js `/qa/*`, `/answers` |
| Điểm/Xếp hạng | Point & Gold, bảng xếp hạng (leaderboard) | Có | **Proxy-Node** | extra.js `/points/me`, `/leaderboard` |
| Kho tri thức | KB: chuyên mục, bài, phiên bản/khôi phục, tags, chuyển bài→KB (base-knowledge) | Có | **Proxy-Node** | extra.js `/kb/*` (tri thức nằm trong news) |
| Thư viện | Upload/sửa/xóa/tải/reindex tài liệu thư viện | Có | **Proxy-Node** | extra.js `/library/*` |
| Phân quyền | Quyền thao tác, quyền duyệt/tạo theo kênh & loại nội dung; settings | Có | **Proxy-Node** | extra.js `/roles`, `/settings` |
| Báo cáo/Xuất | Báo cáo tổng quan + xuất Excel; xuất poll/attendees | Có | **Proxy-Node** | extra.js `/report*`, `/export` |
| Thùng rác | Thùng rác + khôi phục/xóa vĩnh viễn | Có | **Native (bài)** | `/trash`,`/{id}/restore|purge` native; trash kênh/KB → proxy |

> **Cập nhật 16/12 (WAVE 8.2, nhánh `module/news-full`):** bảng trên là hiện trạng TRƯỚC 8.2. Nay 89/89 tuyến
> Node đã native; còn thiếu trích chữ Word/PDF/PowerPoint trong Thư viện (xem HANG-DOI).

## chat → Base Message (Node: routes.js + service.js + extra.js; Rust: chat.rs + chat/extra.rs)
| Nhóm | Tính năng (Base) | Node | Rust | Ghi chú |
|---|---|---|---|---|
| Nhóm/kênh | Tạo nhóm & kênh chat, chỉnh sửa, xóa, đóng nhóm | Có | **Native** | `/conversations` CRUD |
| Nhắn tin trực tiếp | Chat 1-1 (direct) | Có | **Native** | `/direct` |
| Thành viên | Thêm thành viên, rời nhóm, phân quyền Admin nhóm, xóa thành viên | Có | **Native** | `/members`, `/leave`, role, remove |
| Tin nhắn | Gửi, sửa (trong hạn), thu hồi/xóa tin đã gửi, thả reaction | Có | **Native** | `/messages/{mid}` edit/recall/react |
| Tin nhắn | Ghim tin; xem danh sách ghim | Có | **Native** | `/{mid}/pin`, `/pins` |
| Chủ đề (topic) | Luồng/thread trong nhóm (thread + reply) | Một phần | **Native (thread)** | thread_root/reply = "chủ đề" gần đúng |
| Chuyển tiếp | Chuyển tiếp tin nhắn sang nhóm/chủ đề khác | Có | **Native** | `/{mid}/forward` |
| Lưu | Lưu tin nhắn, xem danh sách đã lưu | Có | **Native** | `/{mid}/save`, `/saved` |
| Bình chọn | Tạo poll trong nhóm, vote, đóng poll | Có | **Native** | extra.rs `/polls`, `/vote`, `/poll-close` |
| Công việc | Tạo công việc từ tin nhắn; liên kết đề xuất/task | Có | **Native** | extra.rs `/{mid}/task`, `/links` |
| Thông báo | Tắt/bật thông báo nhóm (mute), ghim hội thoại (pin) | Có | **Native** | `/mute`, `/pin` |
| Tài liệu | Xem tài liệu đã upload trong nhóm; tìm kiếm | Có | **Native** | `/files`, `/search` |
| Đọc/chưa đọc | Đánh dấu đã đọc, lọc nhóm chưa đọc, unread summary | Có | **Native** | `/read`, `/unread` |
| Webhook/Chatbot | Webhook vào nhóm (tạo chatbot từ app khác) | Có | **Native** | extra.rs `/webhooks`, `/hook/{hid}/{token}` |
| Danh mục nhóm | Tạo danh mục quản lý nhóm/kênh | Thiếu | **Thiếu** | Base có, cả hai chưa làm |
| Mời qua link/QR | Mời thành viên vào kênh qua link / QR code | Thiếu | **Thiếu** | Base có, cả hai chưa làm |
| Gọi video | Video call cho nhóm | Thiếu | **Thiếu** | Base có, cả hai chưa làm |
| Dark Mode | Chế độ tối | — | — | UI client, không thuộc backend |

**Hoàn thiện Rust ước lượng: ~85%** (so phần backend đã làm ở Node, gần như native 100%) — thiếu so Base:
danh mục quản lý nhóm, mời qua link/QR, gọi video (cả Node lẫn Rust đều chưa có).

## meetings → Base Meeting (Node: routes.js + ext.js + series.js; Rust: meetings.rs + meetings/ext.rs)
| Nhóm | Tính năng (Base) | Node | Rust | Ghi chú |
|---|---|---|---|---|
| Cuộc họp | Tạo/sửa/xóa/hủy cuộc họp; danh sách, tuần, đếm | Có | **Native** | `/meetings` CRUD, `/week`, `/counts` |
| Phòng họp | Danh mục phòng họp + lịch phòng; liên kết Booking | Có | **Native** | `/rooms*`, `/check` |
| Mời họp | Mời thành viên; xác nhận tham dự (respond) | Có | **Native** | `/{id}/respond`, members trong create |
| Mời khách | Mời khách ngoài (guests) + gửi thư mời | Có | **Native** (trừ gửi thư) | ext.rs `/{id}/guests` native; **`POST /{id}/guests/send` CỐ Ý giữ Node** (SMTP — WAVE 8.4) |
| Điểm danh | Điểm danh, đi muộn, vắng có phép (phục vụ xếp loại) | Có | **Native** | `/{id}/attendance` |
| Chương trình họp | Thêm/sửa/xóa mục chương trình + sắp xếp (agenda) | Có | **Native** | ext.rs `/agenda*` |
| Chuẩn bị | Phân công chuẩn bị (prep) + đánh dấu hoàn thành | Có | **Native** | ext.rs `/prep*` |
| Ghi chú | Ghi chú cá nhân & ghi chú chia sẻ (notes) | Có | **Native** | ext.rs `/my-note`, `/notes` |
| Biên bản | Biên bản/minutes cuộc họp | Có | **Native** | `/{id}/minutes` |
| Tổng hợp/Kết luận | Kết luận cuộc họp: submit/duyệt/trả/mở lại/gửi | Có | **Native** | ext.rs `/conclusion/*` |
| Công việc | Tạo công việc từ cuộc họp / kết luận (assign task) | Có | **Native** | `/conclusions/{cid}/assign` |
| Bình chọn | Poll trong cuộc họp, vote, đóng/mở lại, xuất | Có | **Native** | ext.rs `/polls*` + `/polls/{pid}/export` native |
| Họp lặp lại | Cuộc họp định kỳ / chuỗi (series) | Có | **Native** | `/api/meetings/series*` đã port native (WAVE 8.4) |
| Mẫu in | In cuộc họp theo mẫu (.docx template) | Có | **Native** | `/api/meetings/templates`, `/{id}/docx` native |
| Thống kê | Thống kê cuộc họp (stats) | Có | **Native** | `/api/meetings/stats` native |
| Email thông báo | Thiết lập email thông báo trong cuộc họp | Có | **Native** | cấu hình qua settings + notify |

> **⚠️ CẬP NHẬT 25/12/2026 (WAVE 8.4 — NV-20):** meetings **native 65/66 tuyến**; chỉ cố ý giữ Node
> `POST /api/meetings/{id}/guests/send` (gửi giấy mời qua SMTP). Các dòng "Proxy-Node" cũ cho
> series/mẫu in/thống kê đã **lạc hậu** — nay native. Nguồn chuẩn: `CON-ROI-XUONG-NODE.md`.

**Hoàn thiện Rust ước lượng: ~99%** — chỉ còn gửi thư mời (SMTP) ở Node, đúng khuôn WAVE 8.4.

## booking → Base Booking (Node: routes.js + ext.js; Rust: booking.rs)
| Nhóm | Tính năng (Base) | Node | Rust | Ghi chú |
|---|---|---|---|---|
| Tài nguyên | Tạo/sửa/xóa tài nguyên; nhật ký tài nguyên | Có | **Native** | `/resources*`, `/resources/{rid}/log` |
| Đăng ký | Đăng ký tài nguyên; sửa; xem lịch; xung đột; đếm | Có | **Native** | `/bookings` CRUD, `/calendar`, `/conflicts` |
| Duyệt | Duyệt/từ chối/hủy/trả tài nguyên; cập nhật log chuyến | Có | **Native** | `/{id}/approve|reject|cancel|return|log` |
| Chế độ duyệt | Bật/tắt chế độ duyệt cho từng tài nguyên (rules) | Có | **Native** | `/api/booking/rules` (merge `routes_rest` — đã native) |
| Đặt định kỳ/lặp | Đặt lặp (ngày/tuần) + đặt nhiều tài nguyên 1 lần (batch) | Có | **Native** | `/api/booking/bookings/batch` native (merge `routes_rest`) |
| Nhóm lượt đặt | Xem/duyệt/hủy cả nhóm (group); đổi tài nguyên; nhận xe (pickup) | Có | **Native** | `/group*`, `/change-resource`, `/pickup` đã port native |
| Báo cáo | Báo cáo tổng quan sử dụng tài nguyên | Có | **Native** | `/report` |
| Email thông báo | Email khi đăng ký/duyệt | Có | **Native** | qua notify |
| Nhóm tài nguyên | Tạo & phân quyền nhóm tài nguyên | Thiếu | **Thiếu** | Base có; Node mới có tài nguyên đơn |
| Trường tùy chỉnh | Trường tùy chỉnh theo mục đích sử dụng | Thiếu | **Thiếu** | Base có |
| SLA người duyệt | Thời hạn SLA cho người duyệt booking | Thiếu | **Thiếu** | Base có |
| Theo dõi | Phân quyền người theo dõi tài nguyên | Một phần | **Proxy/Thiếu** | participants có; follower riêng chưa rõ |
| Xuất dữ liệu | Xuất Excel đơn đăng ký | Thiếu | **Thiếu** | Base có |
| Tạo việc Wework | Tạo công việc từ Booking | Thiếu | **Thiếu** | Base có |

> **⚠️ CẬP NHẬT 25/12/2026 (WAVE 8.4 — NV-20):** booking **native 29/29 tuyến** (checker
> `kiem-tuyen-gateway.mjs`: Rust xử lý 29, rơi Node 0). Các dòng "Proxy-Node" cũ (rules, batch,
> group/change-resource/pickup) đã **lạc hậu** — nay native (main.rs merge `routes_with` +
> `routes_rest`, đã gỡ 2 dòng proxy). Nguồn chuẩn: `CON-ROI-XUONG-NODE.md`.

**Hoàn thiện Rust ước lượng: ~95% so với Node** — mọi tuyến Node đã native; còn thiếu là các tính năng
Base-gap mà **Node cũng chưa có** (nhóm tài nguyên, trường tùy chỉnh, SLA người duyệt, xuất Excel, tạo việc Wework).

## drive → Base Drive (Node: index.js + extra.js; Rust: drive.rs)
| Nhóm | Tính năng (Base) | Node | Rust | Ghi chú |
|---|---|---|---|---|
| Drive/Không gian | Tạo/sửa/xóa Drive (spaces), cây thư mục, danh sách | Có | **Native** | `/spaces`, `/tree`, `/list` |
| Thư mục | Tạo thư mục mới, sửa | Có | **Native** | `/folders*` |
| Tệp | Tải tệp lên, đổi tên, chuyển vào thư mục (move) | Có | **Native** | `/files*`, `/move` |
| Phân quyền | Phân quyền truy cập/upload (shares) | Có | **Native** | `/shares*` |
| Tìm kiếm | Tìm kiếm tệp/thư mục; targets; thống kê | Có | **Native** | `/search`, `/targets`, `/stats` |
| Thùng rác | Trash / khôi phục / xóa vĩnh viễn (purge) | Có | **Native** | `/trash`, `/restore`, `/purge` |
| Phiên bản tệp | Tải phiên bản mới, khôi phục phiên bản | Có | **Native** | `/files/{id}/versions*` |
| Soạn thảo | Tài liệu soạn thảo (docs): tạo, sửa nội dung, phiên bản, khóa mềm, xuất .docx | Có | **Native** | `/docs*` (export .docx native) |
| Sửa văn bản thô | Sửa trực tiếp .txt/.md/.csv (text) | Có | **Native** | `/files/{id}/text`, `/docs/{id}/text` |
| Hạn mức | Quota dung lượng theo người/phòng | Có | **Native** | `/quota`, `/quotas*` |
| Yêu thích/Sao chép | Đánh dấu yêu thích; sao chép tệp/thư mục | Có | **Native** | `/favorites`, `/copy` |

**Hoàn thiện Rust ước lượng: ~95%** — gần như native toàn bộ (kể cả xuất .docx & khóa mềm). Base Drive vốn nhỏ (6 bài); không còn khoảng trống đáng kể.

## docs → Base Office (+ Base Knowledge) (Node: docs/*; Rust: docs.rs + docs/*)
| Nhóm | Tính năng (Base) | Node | Rust | Ghi chú |
|---|---|---|---|---|
| Văn bản đến | Tạo/sửa/xóa VB đến, chuyển/chỉ đạo/ý kiến/hoàn thành/lưu | Có | **Native** | incoming.rs đầy đủ vòng đời |
| Văn bản đi | Tạo/sửa/xóa VB đi, trình/duyệt/ký/cấp số/ban hành | Có | **Native** | outgoing.rs |
| Văn bản nội bộ/TB | Tạo VB nội bộ & thông báo, sổ, ban hành, xác nhận đọc | Có | **Native** | internal.rs + `/books` |
| Mã & sổ văn bản | Cài mã văn bản, bộ đếm, sổ văn bản, reset năm mới | Có | **Native** | numbers.rs `/numbers*` |
| Loại/thư mục | Loại văn bản, cây thư mục + phân quyền tạo | Có | **Native** | qua options/ext |
| Trường tùy chỉnh | Trường dữ liệu tùy chỉnh theo loại văn bản | Có | **Native** | ext.rs `/custom-fields`, `/custom` |
| Tags/Nhãn | Nhãn & nhóm nội dung | Có | **Native** | ext.rs `/tags*` |
| Liên kết/phiên bản | Phiên bản cha & liên kết văn bản | Có | **Native** | ext.rs `/links*` |
| Kho lưu trữ | Thiết lập kho lưu trữ, hồ sơ lưu trữ, mượn/trả | Có | **Native** | archive.rs `/archive*` |
| Sổ & báo cáo | Sổ đăng ký đến/đi/theo dõi, thống kê, settings | Có | **Native** | reports.rs `/registers*`, `/stats` |
| In theo mẫu | In văn bản theo mẫu .docx + mẫu in CRUD + QR | Có | **Proxy-Node** | routes-print.js — không có print.rs |
| Upload hàng loạt | Nhập/upload văn bản hàng loạt từ Excel | Có | **Proxy-Node** | routes-import.js — không có import.rs |
| Gửi email ngoài | Gửi văn bản tới email ngoài hệ thống + danh bạ (contacts) | Có | **Proxy-Node** | routes-send.js — không có send.rs |
| Meta/SLA | `/meta`; SLA người duyệt; duyệt lần lượt | Có | **Một phần** | `/meta` → proxy; SLA/duyệt trong vòng đời native |
| Kho tri thức (wiki) | base-knowledge: kho tri thức, thư mục, duyệt tài liệu | Có | **Proxy-Node** | tri thức hiện thuộc **module news** (news_kb), không ở docs |

**Hoàn thiện Rust ước lượng: ~75%** — lõi công văn (đến/đi/nội bộ/số/kho/liên kết/báo cáo) đã native; thiếu
chính: in theo mẫu .docx, upload hàng loạt, gửi email ngoài, `/meta` (proxy). Kho tri thức nằm ở module news.

## tables → Base Table (Node: routes.js + service.js + publicforms.js; Rust: tables_http.rs + tables_svc.rs + tables_formula.rs)
| Nhóm | Tính năng (Base) | Node | Rust | Ghi chú |
|---|---|---|---|---|
| Bảng | Tạo/sửa/xóa bảng mới; danh sách; meta | Có | **Native** | `/tables` CRUD, `/meta` |
| Cột | Tạo cột, sửa/đổi vị trí/xóa cột (reorder) | Có | **Native** | `/columns*`, `/reorder` |
| Công thức | Trường công thức + kiểm tra công thức | Có | **Native** | `/formula/check`, tables_formula.rs |
| Bản ghi | Nhập/sửa/xóa dữ liệu bản ghi, xóa hàng loạt | Có | **Native** | `/records*`, `/bulk-delete` |
| Thùng rác | Khôi phục/xóa vĩnh viễn bản ghi, dọn rác | Có | **Native** | `/restore`, `/purge`, `/trash/empty` |
| Chế độ xem | Views (bộ lọc/hiển thị) CRUD | Có | **Native** | `/views*` |
| Phân quyền | Thành viên bảng + vai trò (members) | Có | **Native** | `/members` |
| Biểu mẫu | Form thu thập + token công khai | Có | **Native** | `/forms*`, `/forms/{fid}/token` |
| From Base Table | Trường tham chiếu dùng ở Request/Workflow | Có | **Native** | options + link trong requests/workflow |
| Nhập Excel | Nhập dữ liệu từ Excel: parse + commit | Có | **Native** | `/{id}/import` + `/{id}/import/parse` đã native |
| Xuất Excel | Xuất dữ liệu ra Excel | Có | **Native** | `/{id}/export` native |
| Cấu hình | settings (ghi) | Có | **Một phần** | GET native; **PUT → Proxy-Node** (bộ nhớ đệm cấu hình — CỐ Ý giữ Node) |
| Form công khai | Trang nộp form công khai + chống spam (publicforms) | Có | **Native** | `GET/POST /api/public/tables/forms/{token}` native (WAVE 8.4 Phase C) |

> **⚠️ CẬP NHẬT 25/12/2026 (WAVE 8.4 — NV-20):** tables **native 37/39 tuyến**; chỉ còn
> `PUT /api/tables/settings` (ghi cấu hình — giữ Node tránh lệch cache) rơi proxy. Các dòng
> "Proxy-Node" cũ cho export/import/parse/form-công-khai đã **lạc hậu** — nay native. Nguồn chuẩn:
> `CON-ROI-XUONG-NODE.md`.

**Hoàn thiện Rust ước lượng: ~98%** — gần đủ native (bảng/cột/bản ghi/view/form/công thức/xuất-nhập Excel/
form công khai); chỉ còn **PUT settings** giữ Node (bộ nhớ đệm cấu hình).
