# Đối chiếu 8 nhóm API Lark còn lại ↔ CloneBase

> Đo ngày **30/12/2026**. Bổ sung trực tiếp cho [DOI-CHIEU-LARK.md](DOI-CHIEU-LARK.md) §9 và
> [BANG-DOI-CHIEU-CUOI.md](BANG-DOI-CHIEU-CUOI.md) §0–§1.  
> **Nguồn Lark:** 8 tệp khai báo tĩnh từ SDK chính thức `larksuite/node-sdk` nhánh `main` —
> `https://raw.githubusercontent.com/larksuite/node-sdk/main/code-gen/projects/<ten-nhom>.ts`.  
> **Nguồn CloneBase:** chỉ đọc tài liệu trong `platform-rust/docs/` theo phạm vi lane Thiết kế
> ([00-CHI-MUC-DOI-CHIEU.md](00-CHI-MUC-DOI-CHIEU.md),
> [DANH-SACH-TONG-HOAN-THANH.md](DANH-SACH-TONG-HOAN-THANH.md) dòng 58–86 liệt kê đủ 29 phân hệ,
> [DOI-CHIEU-WEWORK.md](DOI-CHIEU-WEWORK.md), [DOI-CHIEU-E-HIRING.md](DOI-CHIEU-E-HIRING.md),
> [DOI-CHIEU-DRIVE-ONBOARD.md](DOI-CHIEU-DRIVE-ONBOARD.md),
> [DOI-CHIEU-BOOKING-MEETING.md](DOI-CHIEU-BOOKING-MEETING.md),
> [DOI-CHIEU-SAN-PHAM-OFFICE.md](DOI-CHIEU-SAN-PHAM-OFFICE.md),
> [DOI-CHIEU-TEST-KNOWLEDGE-CASE.md](DOI-CHIEU-TEST-KNOWLEDGE-CASE.md)).  
> **Không mở** `crates/` (kể cả `admin.rs`), `server/`, `.env`, `data/`, hay tài liệu của
> `citizen`, `gpmb`, `hrm`, `payroll`, xác thực/phân quyền.

---

## 0. Kết quả đếm endpoint (tái lập bằng regex chuẩn)

Dùng đúng biểu thức trong bản giao việc, chuẩn hóa `:\w+` → `:id` trước khi loại trùng theo cặp
`(method, path)`:

```regex
\$\{this\.domain\}(/open-apis/[^`]+)`[^}]*?method:\s*"([A-Z]+)"
```

| Nhóm | Tệp SDK | Đếm được | Số cũ | Khớp? | Phân bố version | Phương thức HTTP |
|---|---|---:|---:|---|---|---|
| `hire` | `hire.ts` (2,30 MB) | **182** | 179 | **Lệch +3** (`v1` = **179**, `v2` = **3**) | `v1`: 179 · `v2`: 3 | GET 77 · POST 76 · PATCH 10 · PUT 10 · DELETE 9 |
| `vc` | `vc.ts` (851 KB) | **113** | 113 | Khớp | `v1`: 112 · `realtime`: 1 | POST 63 · GET 35 · PATCH 12 · DELETE 2 · PUT 1 |
| `mail` | `mail.ts` (684 KB) | **107** | 107 | Khớp | `v1`: 107 | GET 39 · POST 38 · DELETE 19 · PUT 6 · PATCH 5 |
| `task` | `task.ts` (641 KB) | **80** | 80 | Khớp | `v1`: 23 · `v2`: 57 | POST 34 · GET 26 · DELETE 11 · PATCH 8 · PUT 1 |
| `drive` | `drive.ts` (460 KB) | **64** | 64 | Khớp | `v1`: 60 · `v2`: 4 | POST 27 · GET 23 · DELETE 7 · PATCH 4 · PUT 3 |
| `sheets` | `sheets.ts` (138 KB) | **27** | 27 | Khớp | `v3`: 27 | GET 10 · POST 8 · DELETE 4 · PATCH 3 · PUT 2 |
| `docx` | `docx.ts` (9,39 MB) | **19** | 19 | Khớp | `v1`: 19 | GET 9 · POST 5 · PATCH 3 · DELETE 2 |
| `wiki` | `wiki.ts` (129 KB) | **16** | 16 | Khớp | `v1`: 1 · `v2`: 15 | POST 8 · GET 6 · PUT 1 · DELETE 1 |
| **Tổng** | | **608** | **605** | **+3 (`hire/v2`)** | | |

> **Giải thích lệch +3 ở `hire`:** `hire/v1` tái lập **đúng khít 179**. Trên nhánh `main` của
> `larksuite/node-sdk`, Lark đã bổ sung **3 endpoint `v2`**:
> `GET /open-apis/hire/v2/interview_records`,
> `GET /open-apis/hire/v2/interview_records/:id`,
> `GET /open-apis/hire/v2/talents/:id`.
> Không phải lỗi regex.

*(Tóm tắt tín hiệu từ khóa trên mã nguồn từng tệp SDK: `hire`: `custom_field` 70, `template` 84,
`formula` 4, `permission` 24 · `vc`: `permission` 30, `template` 10 · `mail`: `template` 94,
`permission` 64 · `task`: `custom_field` 84 · `drive`: `permission` 108 · `sheets`: `formula` 8 ·
`docx`: `template` 38 · `wiki`: 0 ở cả sáu từ khóa.)*

---

## 1. Phát hiện lớn nhất: **BẰNG CHỨNG NGƯỢC** cho giả thuyết *"API Lark không phơi việc dựng khuôn"*

[BANG-DOI-CHIEU-CUOI.md](BANG-DOI-CHIEU-CUOI.md) §1.2 kết luận trên 3 nhóm (`corehr`,
`performance`, `apaas`): *"API của Lark phơi DỮ LIỆU của khuôn, không phơi việc DỰNG khuôn."*

Đo nốt 8 nhóm còn lại cho thấy kết luận đó **KHÔNG đúng đồng loạt trên toàn Lark**. Cần tinh chỉnh
thành **ba trường hợp tách bạch**:

| Trường hợp | Nhóm & endpoint chứng minh | Ý nghĩa |
|---|---|---|
| **Bằng chứng NGƯỢC #1 — TẠO trường tùy chỉnh & tùy chọn qua API** | `task/v2/custom_fields` (8 endpoint): `POST` tạo trường (`number`, `datetime`, `member`, `single_select`, `multi_select`, `text`), `PATCH` sửa, `POST /:id/add` & `remove` gắn/gỡ vào `tasklist`, `POST /:id/options` & `PATCH /:id/options/:id` | **Bác bỏ** việc khái quát hóa *"không API nào tạo trường"* sang toàn nền tảng |
| **Bằng chứng NGƯỢC #2 — DỰNG biểu mẫu đặt phòng CÓ điều kiện hiển thị qua API** | `vc/v1/reserve_configs/:id/form` (`PATCH`): ghi `reserve_form_config.custom_list[]` gồm `custom_type`, `key`, `need_fill`, `title`, `options[]`, và **`conditions[]`** (`custom_key`, `option_keys`) | API phơi cả việc **tạo trường và ràng buộc ẩn/hiện** của biểu mẫu đặt phòng |
| **Bằng chứng NGƯỢC #3 — TẠO trường tùy chỉnh cho TÍCH HỢP ngoài (eco-partner)** | `hire/v1/eco_account_custom_fields` (`POST`, `PATCH batch_update`, `POST batch_delete`) và `hire/v1/eco_background_check_custom_fields` (`POST`, `PATCH batch_update`, `POST batch_delete`, **9 kiểu**: `text`, `textarea`, `number`, `boolean`, `select`, `multiselect`, `date`, `file`, `resume`) | Trong **cùng một nhóm `hire`**, Lark mở CRUD trường cho đối tác tích hợp ngoài |
| **Mở một phần (sửa nhãn/lựa chọn, không tạo/đổi kiểu)** | `hire/v1/offer_custom_fields/:id` (`PUT`): chú thích SDK ghi rõ không cho đổi kiểu trường và không sửa giá trị trường kiểu `formula` | Vùng trung gian |
| **Bằng chứng THUẬN (nội bộ chỉ `GET`, dựng ở hậu đài)** | **11 endpoint** nội bộ trong `hire/v1`: `job_schemas`, `job_requirement_schemas`, `offer_schemas/:id`, `registration_schemas`, `portal_apply_schemas`, `interview_registration_schemas`, `interview_feedback_forms`, `offer_application_forms` (+ `/:id`), `offer_approval_templates`, `job_processes` — **100% `GET`** | Giữ đúng quy luật cũ đối với **biểu mẫu & quy trình tuyển dụng nội bộ** |
| **Khuôn nội dung / cấu hình không gian làm việc** | `docx/v1` (65 khóa đối tượng khối, 59 loại khối/nhúng), `sheets/v3` (`filter_views` + `conditions`), `wiki/v2` (`spaces` + `setting` + `nodes`), `mail/v1` (`templates`, `rules`, `folders`, `labels`) | Không có "trường tùy chỉnh" kiểu CSDL, nhưng cho phép **tạo cấu trúc** (tài liệu, góc nhìn lọc, không gian tri thức, luật lọc thư, mẫu thư) |

> **Kết luận tinh chỉnh:** Quy luật của Lark thực chất là **theo mục đích mở tích hợp**, không phải
> cấm tuyệt đối:
> - **Đóng (chỉ `GET`):** lược đồ lõi nội bộ ảnh hưởng dữ liệu nhân sự/tổ chức/low-code (`corehr`,
>   `performance`, `apaas`, và 11 endpoint schema/template nội bộ của `hire`).
> - **Mở (CRUD):** cấu hình công việc gọn (`task/v2/custom_fields`), biểu mẫu đặt phòng
>   (`vc/v1/reserve_configs/:id/form`), và trường bắt tay với đối tác ngoài (`hire/v1/eco_*`).

---

## 2. Phân tích từng nhóm (trả lời đủ 3 câu bắt buộc)

> **Quy tắc 4:** Mọi dòng so sánh *"ta có mà họ không có"* dưới đây chỉ được phép ghi khi **tệp SDK
> đã đo hoặc tài liệu đối chiếu** chứng minh rõ ràng giới hạn phía API; những thứ không kết luận
> được về giao diện sản phẩm sẽ ghi rõ là *"không có trong API đã đo"*, không suy diễn sang cả
> sản phẩm.

### 2.1 `hire` — Tuyển dụng (`182` endpoint: `v1` = `179`, `v2` = `3`)

1. **Khuôn hay dựng sẵn?** **Dựng sẵn nghiệp vụ tuyển dụng doanh nghiệp, kèm hai lớp khuôn trái ngược nhau:**
   - **Nội bộ (chỉ đọc khuôn):** 11 endpoint `*_schemas`, `*_forms`, `offer_approval_templates`,
     `job_processes` đều là `GET`. Tức tin tuyển dụng, tờ trình offer, quy trình phỏng vấn được
     **dựng trong hậu đài**. Có xuất hiện `formula` (4 lượt, ở kiểu dữ liệu trả về của schema offer).
   - **Đối tác tích hợp (`eco_*` — tạo được khuôn):** `eco_account_custom_fields` (3 endpoint),
     `eco_background_check_custom_fields` (3 endpoint, 9 kiểu trường), `eco_background_check_packages`
     (3), `eco_exam_papers` (3) đều có `POST` tạo + `PATCH batch_update` + `POST batch_delete`.
   - **Độ rộng nghiệp vụ (đo từ đường dẫn):** `websites` (12 — trang tuyển dụng & kênh đăng),
     `jobs` (12), `applications` (12 — `transfer_stage`, `transfer_onboard`, `terminate`,
     `recover`, `diversity_inclusions/search`), `talents` (11), `agencies` (7 — headhunter &
     `protection_period`), `offers` (6), `referral_account` (6 — thưởng giới thiệu),
     `tripartite_agreements` (4 — thỏa thuận 3 bên sinh viên), `talent_blocklist` (1),
     `external_*` (đồng bộ ứng tuyển/phỏng vấn/offer/kiểm tra lý lịch từ hệ thống ngoài).
   - **3 endpoint `v2` mới:** `GET /hire/v2/talents/:id` (trả thêm `talent_pool_ref_list_v2`,
     `note_list_v2`), `GET /hire/v2/interview_records` và `/:id` (có `abilities` / `ability_assessments`).
2. **CloneBase có đối ứng không?** **Có — phân hệ `recruit`** (một trong 29 phân hệ,
   [DANH-SACH-TONG-HOAN-THANH.md](DANH-SACH-TONG-HOAN-THANH.md):81,
   [DOI-CHIEU-E-HIRING.md](DOI-CHIEU-E-HIRING.md)). Nhưng **hai bài toán khác nhau**: Lark chạy
   phễu tuyển dụng doanh nghiệp (talent pool, jobsite, headhunter, thưởng giới thiệu, kiểm tra lý
   lịch thuê ngoài); `recruit` chạy thủ tục thi/xét tuyển công chức (định biên, hội đồng chấm,
   điểm ưu tiên, xử lý đồng hạng, vòng đời ẩn danh hồ sơ — xem `DOI-CHIEU-E-HIRING.md` §3–§4).
3. **Khoảng cách đáng vá vs KHÔNG cần:**
   - **Đáng cân nhắc (T3, không gấp):** cổng nộp hồ sơ công khai tương tự `websites` (phù hợp
     đơn trực tuyến 1 cửa, cần thiết kế bảo vệ dữ liệu riêng); nhập/xuất dữ liệu và đánh giá theo
     năng lực (`ability_assessments`).
   - **KHÔNG cần cho cơ quan nhà nước:** `agencies` (headhunter), `referral_account` (thưởng giới
     thiệu), `tripartite_agreements`, `eco_background_check_*`, `diversity_inclusions`,
     `external_*`.

---

### 2.2 `vc` — Họp trực tuyến & phòng họp (`113` endpoint)

1. **Khuôn hay dựng sẵn?** **Dựng sẵn phần gọi/phòng/báo cáo, nhưng CÓ cấu hình biểu mẫu động qua API:**
   - **Bằng chứng khuôn động:** `PATCH /vc/v1/reserve_configs/:id/form` cho phép cập nhật
     `reserve_form_config.custom_list[]` gồm `custom_type`, `key`, `need_fill`, `title`,
     `placeholder`, `options[]` (`is_other`), và **`conditions[]`** (hiện/ẩn trường theo lựa chọn
     trước).
   - **Cấu hình phòng & hạn chế đặt phòng (30 endpoint nhóm `room*`/`*config*`):** `rooms` (7,
     CRUD), `room_levels` (7, cây tòa nhà/tầng), `reserve_configs` (8 — `approval_config`,
     `time_config` mở/đóng/giới hạn thời lượng, `reserve_scope_config` theo người/phòng ban,
     `admin`, `disable_inform`, `form`), `room_configs` (5 — màn hình `digital_signage`, mã truy
     cập), `scope_config` (3).
   - **Phần lõi họp trực tuyến:** `meetings` (16 — điều khiển host, ghi hình, phụ đề, đuổi thành
     viên, đổi tên, đăng ký sự kiện), `reserves` (5), `exports` (6), `bots` (5), `notes` (4),
     `materials` (3), `reports` (2), `recordings` (2), `realtime/endpoint` (1).
   - **Đáng chú ý — gần 1/3 là AI:** **34/113 endpoint** thuộc 5 cụm `my_ai_*`:
     `my_ai_vc_meeting` (11 — tóm tắt từng mục/bước, recap stream, gợi ý câu hỏi, rút việc cần làm),
     `my_ai_room` (11 — check-in, tự nhả phòng, chào mừng tự động),
     `my_ai_vc` (6), `my_ai_mm` (5 — bóc tách media/minutes), `my_ai_sip` (1).
2. **CloneBase có đối ứng không?** **Một phần — `meetings` và `booking`** (hai phân hệ trong 29,
   [DOI-CHIEU-BOOKING-MEETING.md](DOI-CHIEU-BOOKING-MEETING.md)). `meetings` giải quyết thể thức
   họp hành chính (giấy mời, biên bản, kết luận, điểm danh, chủ trì duyệt); `booking` quản đặt
   phòng họp, xe công, thiết bị (đọc phòng trực tiếp từ `mt_rooms`, có khoảng đệm, quy định
   lượt/tháng, SLA duyệt, trường tùy chỉnh theo loại tài nguyên — xem `DOI-CHIEU-BOOKING-MEETING.md` §3).
   **Không có** cầu truyền hình (WebRTC/video call), ghi hình/phụ đề, và lớp `my_ai_*`.
3. **Khoảng cách đáng vá vs KHÔNG cần:**
   - **Đáng cân nhắc (T2/T3):** điều kiện ẩn/hiện cho trường tùy chỉnh khi đặt phòng/xe (mô hình
     `custom_list[].conditions[]` ở `reserve_configs/:id/form`), phân quyền phạm vi đặt phòng theo
     người/phòng ban (`reserve_scope_config`) nếu `booking` cần khóa chặt hơn, cấu trúc cấp bậc địa
     điểm (`room_levels`) khi có nhiều trụ sở/cơ sở.
   - **KHÔNG cần tự dựng lúc này:** cầu truyền hình gốc (nếu cần họp online, gắn link phòng họp
     bên ngoài rẻ và ổn định hơn nhiều), `digital_signage`, `bots`, và 34 endpoint `my_ai_*` (phần
     mềm nội bộ của Lark, không phải rào chắn bán cho cơ quan nhà nước).

---

### 2.3 `mail` — Hộp thư điện tử (`107` endpoint)

1. **Khuôn hay dựng sẵn?** **Dựng sẵn hoàn toàn nghiệp vụ hộp thư chuẩn, có CRUD quy tắc & mẫu thư:**
   - Không có `custom_field`, không có `formula`, không có lược đồ động.
   - **3 tài nguyên chính:**
     - `user_mailboxes/:id` (**64 endpoint**): thư (`messages`, gồm `recall`, `send_status`,
       `cancel_scheduled_send`, `batch_modify`, `batch_trash`, `get_by_card`), chuỗi (`threads`),
       bản nháp (`drafts`), thư mục (`folders`), nhãn (`labels`), **mẫu thư (`templates`)**,
       **luật lọc thư tự động (`rules` gồm `condition.match_type/items[]` + `action.items[]` +
       `ignore_the_rest_of_rules` + `reorder`)**, danh bạ (`mail_contacts`), bí danh (`aliases`),
       `settings/send_as`, `settings/signatures`, `accessible_mailboxes`, `event/subscribe`.
     - `mailgroups/:id` (**24 endpoint**): CRUD nhóm thư, bí danh, quản lý, thành viên, và
       **`permission_members`** (ai được gửi vào nhóm).
     - `public_mailboxes/:id` (**17 endpoint**): hộp thư dùng chung (cơ quan/bộ phận), thành viên,
       bí danh, thùng rác (`remove_to_recycle_bin`).
     - Khác: `POST /multi_entity/search`, `POST /users/query` (2).
2. **CloneBase có đối ứng không?** **KHÔNG** có phân hệ hộp thư điện tử trong 29 phân hệ
   ([DANH-SACH-TONG-HOAN-THANH.md](DANH-SACH-TONG-HOAN-THANH.md):58–86;
   [DOI-CHIEU-LARK.md](DOI-CHIEU-LARK.md):82). CloneBase chỉ có hạ tầng **gửi mail ra ngoài** (SMTP /
   hàng đợi thư — nhắc trong `DANH-SACH-TONG-HOAN-THANH.md`:108).
3. **Khoảng cách đáng vá vs KHÔNG cần:**
   - **KHÔNG đáng tự xây hộp thư điện tử.** Cơ quan nhà nước Việt Nam đã dùng hệ thống thư công vụ
     của tỉnh/thành hoặc nhà cung cấp chuyên dụng (IMAP/SMTP). Tự vận hành máy chủ mail (chống spam,
     DKIM/SPF/DMARC, uy tín IP, lưu trữ lâu dài) là gánh nặng vận hành lớn, không phải trụ T1–T2.
   - **Điểm nhỏ có thể tham khảo (T3):** khái niệm **mẫu thư dùng lại** và **hàng đợi hẹn giờ / thu
     hồi nội bộ** nếu sau này mở rộng thông báo; với quy mô hiện tại, giữ gửi SMTP là hợp lý.

---

### 2.4 `task` — Quản lý công việc (`80` endpoint: `v1` = `23`, `v2` = `57`)

1. **Khuôn hay dựng sẵn?** **Dựng sẵn cốt lõi công việc, NHƯNG là BẰNG CHỨNG NGƯỢC mạnh nhất về dựng khuôn qua API:**
   - `task/v2/custom_fields` (**8 endpoint**): `POST` tạo mới trường, `PATCH` sửa, `POST /:id/add`
     và `remove` gắn vào `tasklist`, `POST /:id/options` và `PATCH /:id/options/:id` quản lý tùy
     chọn màu sắc/ẩn hiện, `GET` danh sách & chi tiết.
   - Hỗ trợ **6 kiểu trường khai báo trong `task.ts`**: `number` (định dạng `normal`, `percentage`,
     `cny`, `usd`, `custom`, ký hiệu trái/phải, dấu phân cách nghìn, số lẻ), `datetime`, `member`
     (`multi`), `single_select`, `multi_select`, `text`.
   - Phần nghiệp vụ `v2` (ngoài `custom_fields`): `tasks` (18 — gồm `subtasks`, `set_ancestor_task`,
     `add_dependencies`/`remove_dependencies` chỉ có 2 chiều `prev` | `next` trong API, `add_reminders`,
     `add_members`, `search`), `tasklists` (14 — có `activity_subscriptions`), `sections` (6),
     `comments` (5), `attachments` (4), `task_v2` (2 — `list_related_task`, `task_subscription`).
   - Có `repeat_rule?: string` (xuất hiện 33 lần trong `task.ts`), `rich_summary`, `rich_description`.
2. **CloneBase có đối ứng không?** **Có — phân hệ `tasks`** (1 trong 29 phân hệ,
   [DOI-CHIEU-WEWORK.md](DOI-CHIEU-WEWORK.md) §3). `tasks` hiện có 23 bảng, 67 đường dẫn API, **13
   kiểu trường tùy chỉnh** (`FIELD_TYPES` gồm cả `money`, `file`, `heading` và điều kiện hiện
   `cond_field_id` + `cond_values`), **4 quan hệ phụ thuộc** (`FS`, `SS`, `FF`, `SF`, tự dời dây
   chuyền `auto_shift`, phát hiện vòng lặp BFS), luồng duyệt kết quả (`submit`/`approve`/`return`),
   việc lặp lại 4 chu kỳ theo ngày làm việc, thao tác hàng loạt 500 việc/lần.
   *(Lưu ý Quy tắc 4: `task.ts` chỉ khai báo `type: "prev" | "next"` và 6 kiểu trường trong API
   `task/v2`; ta **không** khẳng định giao diện Lark Task không có thêm kiểu hay chế độ phụ thuộc.)*
3. **Khoảng cách đáng vá vs KHÔNG cần:**
   - **Khoảng cách đáng chú ý (T3):**
     - `activity_subscriptions` (theo dõi biến động cả một `tasklist`/dự án theo kênh sự kiện) — hữu ích
       khi nối sang thông báo/tự động hóa.
     - Định dạng số tùy chỉnh (`percentage`, đơn vị, phân cách nghìn, số lẻ) cho trường kiểu số.
     - Văn bản giàu định dạng (`rich_summary`/`rich_description`) nếu thực sự cần đính ảnh/bảng trong
       mô tả việc.
   - **Đủ dùng, KHÔNG cần chạy theo:** đổi mô hình sang `tasklist` đa-gắn của Lark (`add_tasklist`
     nhiều-nhiều) — mô hình dự án/phòng + việc cha-con + `DEP_TYPES` 4 quan hệ hiện tại khớp sát
     nghiệp vụ hành chính hơn.

---

### 2.5 `drive` — Kho tệp & phân quyền chia sẻ (`64` endpoint: `v1` = `60`, `v2` = `4`)

1. **Khuôn hay dựng sẵn?** **Dựng sẵn hoàn toàn (hạ tầng lưu trữ tệp dùng chung).**
   - Không có `custom_field`, không có `formula`, không có `template`.
   - **Cụm chức năng:**
     - `files` (`v1`: 33, `v2`: 2): cây thư mục (`create_folder`), lối tắt (`create_shortcut`),
       sao chép/di chuyển, tải lên theo mảnh (`upload_prepare` → `upload_part` → `upload_finish`
       + `upload_all`), phiên bản (`versions`), bình luận/trả lời/reaction/lượt thích (`v2/files/:id/likes`),
       lịch sử xem (`view_records`), thống kê (`statistics`), đăng ký theo dõi thay đổi.
     - `permissions` (`v1`: 12, `v2`: 2): quyền thành viên từng tệp/thư mục, chuyển chủ sở hữu
       (`transfer_owner`), kiểm tra quyền (`auth`), liên kết chia sẻ công khai có mật khẩu, và
       **`v2/permissions/:id/public`** tách rất rõ 5 chiều: `external_access_entity` (có mức
       `allow_share_partner_tenant`), `security_entity` (sao chép/tải/in), `comment_entity`,
       `share_entity` (`anyone` | `same_tenant`), `manage_collaborator_entity`, `link_share_entity`.
     - `medias` (6): tải ảnh/tệp nhúng trong tài liệu.
     - `export_tasks` (3) — xuất ra `docx | pdf | xlsx | csv | base | pptx` (có cờ
       **`only_schema?: boolean`** để xuất riêng lược đồ!) và `import_tasks` (2) — nhập tệp rời
       thành tài liệu online (`point: { mount_type, mount_key }`).
     - `metas/batch_query` (1), `user/*subscription*` (3).
2. **CloneBase có đối ứng không?** **Có — phân hệ `drive`** (1 trong 29 phân hệ,
   [DOI-CHIEU-DRIVE-ONBOARD.md](DOI-CHIEU-DRIVE-ONBOARD.md) Phần I). Đã có 10 bảng: 3 không gian
   (`my`/`dept`/`org`), tài liệu soạn nội bộ có phiên bản (`drive_docs` + `drive_doc_versions`),
   phiên bản tệp tải lên (`drive_versions`), chia sẻ từng mục theo người/phòng (`drive_shares`),
   hạn mức dung lượng (`drive_quotas`), yêu thích/gần đây, nối trình ký (`drive_sign_links`), và
   bình luận qua lõi `core_comments`.
3. **Khoảng cách đáng vá vs KHÔNG cần:**
   - **Đáng vá (T2/T3):**
     - **Chính sách chia sẻ đa chiều** kiểu `drive/v2/permissions/:id/public` (tách riêng quyền *xem*,
       *bình luận*, *sao chép/tải xuống*, *chia sẻ tiếp*), rất hợp với yêu cầu bảo mật văn bản nhà
       nước.
     - **Tải lên theo mảnh (`upload_prepare/part/finish`)** nếu cơ quan tải tệp hồ sơ lớn (bản vẽ,
       scan dày).
     - **Lối tắt (`shortcut`)** và **chuyển chủ sở hữu (`transfer_owner`)** khi cán bộ nghỉ/điều chuyển.
   - **KHÔNG cần (ngược lại còn nên thận trọng):** liên kết công khai không đăng nhập (`anyone_readable` /
     `anyone_editable`) — rủi ro lộ tài liệu nội bộ nếu bật mặc định cho cơ quan nhà nước.

---

### 2.6 `sheets` — Bảng tính trực tuyến (`27` endpoint, toàn bộ `v3`)

1. **Khuôn hay dựng sẵn?** **Công cụ/khuôn bảng tính dạng lưới**, nhưng tệp SDK `sheets.ts` chỉ phơi
   **lớp điều khiển cấu trúc & góc nhìn (`v3`)**:
   - **Phạm vi `sheets/v3` (27 endpoint, 0 lượt `v2`, 0 lượt `values`):**
     - `spreadsheets` CRUD cơ bản (`POST`, `GET`, `PATCH`) và thông tin sheet (`query`, `GET`).
     - `move_dimension` (di chuyển hàng/cột).
     - `find` và `replace` (có cờ `include_formulas?: boolean`, trả về `matched_formula_cells`).
     - `filter` (4 endpoint: tạo, xem, cập nhật, xóa bộ lọc của sheet).
     - **`filter_views` + `conditions`** (10 endpoint: nhiều góc nhìn lọc độc lập trên cùng một
       sheet, mỗi điều kiện có `filter_type`, `compare_type`, `expected[]`).
     - `float_images` (5 endpoint: ảnh nổi).
   - *(Ghi chú Quy tắc 2 & 4: việc `code-gen/projects/sheets.ts` không chứa API đọc/ghi ô `values`
     **không** có nghĩa Lark Sheets không có API ô — API ô cũ có thể nằm ngoài nhánh `code-gen/v3`
     của SDK này. Kết luận chỉ áp dụng cho `sheets.ts` đã tải.)*
2. **CloneBase có đối ứng không?** **Không có trình bảng tính cộng tác tự do** tương đương Excel/Sheets.
   Gần nhất là phân hệ **`tables`** (CSDL dạng bảng có 14 loại cột, 12 hàm công thức, 4 view —
   [DOI-CHIEU-LARK.md](DOI-CHIEU-LARK.md) §4) và hạ tầng nhập/xuất Excel (`assets_xlsx`, nêu trong
   `00-CHI-MUC-DOI-CHIEU.md`:117).
3. **Khoảng cách đáng vá vs KHÔNG cần:**
   - **Đáng tham khảo (T2/T3 cho `tables`):** khái niệm **`filter_views` (nhiều góc nhìn lọc cá nhân/
     nhóm lưu sẵn trên cùng một bảng mà không đè bộ lọc của người khác)** — hữu ích khi nhiều phòng
     dùng chung một bảng.
   - **KHÔNG đáng tự xây trình bảng tính cộng tác kiểu Excel/Lark Sheets** (đồng bộ thời gian thực,
     hàng trăm hàm bảng tính, đồ thị/pivot, CRDT/OT) — chi phí rất cao trong khi cơ quan nhà nước
     dùng Excel để tính nháp và dùng `tables` / `payroll` cho dữ liệu có cấu trúc, phân quyền 2 lớp.

---

### 2.7 `docx` — Trình soạn thảo tài liệu theo khối (`19` endpoint, toàn bộ `v1`)

1. **Khuôn hay dựng sẵn?** **Khuôn tài liệu có cấu trúc dạng cây khối (`blocks`)**, cực giàu về
   ngữ nghĩa dù chỉ có 19 endpoint:
   - Tệp `docx.ts` nặng **9,39 MB** (133.111 dòng) không phải vì nhiều endpoint mà vì **mô hình khối
     lồng nhau** lặp lại trong kiểu TypeScript. Đếm chính xác từ khai báo đối tượng Block đầu tiên:
     **65 khóa** (= 4 khóa cấu trúc `block_id`, `parent_id`, `children`, `block_type` + 1
     `comment_ids` + 1 `undefined` + **59 loại khối/nhúng**).
   - **59 loại khối gồm:**
     - Văn bản & bố cục: `page`, `text`, `heading1`–`heading9`, `bullet`, `ordered`, `code`, `quote`,
       `quote_container`, `equation`, `todo`, `callout`, `divider`, `grid`, `grid_column`, `table`,
       `table_cell`, `image`, `file`, `iframe`, `diagram`, `link_preview`, `view`.
     - **Nhúng sống các ứng dụng khác của Lark:** `bitable`, `sheet`, `mindnote`, `board`, `task`,
       `okr`, `okr_objective`, `okr_key_result`, `okr_progress`, `wiki_catalog`, `sub_page_list`,
       `reference_base`, `project`, `chat_card`, `jira_issue`, `isv`, `add_ons`, `ai_template`.
     - Khối họp & đồng bộ: `agenda`, `agenda_item`, `agenda_item_title`, `agenda_item_content`,
       `meeting_notes_qa`, `vc_tabs`, `vc_summary_tab`, `vc_transcript_tab`, `minutes`,
       `source_synced`, `reference_synced`.
   - Endpoint chia làm 2 cụm: `documents` (12 — tạo tài liệu, đọc `raw_content`, CRUD/batch khối,
     tạo cây hậu duệ `descendant`, **`blocks/convert`** chuyển `markdown | html` thành khối!) và
     `chats/:id/announcement` (7 — **thông báo ghim trong nhóm chat** dùng chung mô hình khối!).
2. **CloneBase có đối ứng không?** **Lệch nghĩa như đã cảnh báo ở [DOI-CHIEU-LARK.md](DOI-CHIEU-LARK.md):75:**
   - Phân hệ **`docs`** của CloneBase là **văn bản đến / văn bản đi / số hiệu / sổ công văn** theo
     nghiệp vụ hành chính nhà nước ([DOI-CHIEU-SAN-PHAM-OFFICE.md](DOI-CHIEU-SAN-PHAM-OFFICE.md)) —
     Lark không có phân hệ tương ứng.
   - Phần soạn tài liệu trong hệ thống của CloneBase nằm ở **`drive_docs`** (+ `drive_doc_versions`,
     trong phân hệ `drive`) và **`news_kb_articles`** (trong phân hệ `news`), không phải `docs`.
3. **Khoảng cách đáng vá vs KHÔNG cần:**
   - **Đáng cân nhắc (T3):**
     - **Chuyển đổi `markdown | html` ↔ khối / tài liệu** (`blocks/convert`) giúp nhập liệu và sinh
       mẫu báo cáo linh hoạt hơn.
     - **Nhúng tham chiếu nhẹ** (ví dụ nhúng mã một việc, bảng, mục tiêu vào biên bản/bài tri thức)
       bằng thẻ liên kết thay vì dựng lại cả hệ block 59 loại.
   - **KHÔNG đáng sao chép kiến trúc 59 loại khối cộng tác thời gian thực** (CRDT, đồng bộ `source_synced` /
     `reference_synced`, nhúng Jira/AI/VC tabs) — cơ quan nhà nước xuất/in văn bản chuẩn Nghị định
     30/2020 (`.docx` mẫu qua `docx_template`, A4), ưu tiên tính chính xác thể thức và ký số hơn
     soạn thảo đa phương tiện.

---

### 2.8 `wiki` — Không gian tri thức (`16` endpoint: `v1` = `1`, `v2` = `15`)

1. **Khuôn hay dựng sẵn?** **Khuôn tổ chức cây tri thức** (mỏng, sạch, không có trường tùy chỉnh
   hay công thức):
   - **`spaces`:** tạo/xem/liệt kê không gian (`space_type`: `team | person | my_library |
     my_library_resigned`; `visibility`: `public | private`; `open_sharing`: `open | closed`),
     **`PUT /spaces/:id/setting`** (3 thiết lập: `create_setting`, `security_setting`,
     `comment_setting`), quản lý `members` (3 endpoint).
   - **`nodes`:** tạo/xem/liệt kê cây nút, `copy`, `move`, `update_title`,
     **`move_docs_to_wiki`** (chuyển tài liệu từ Drive vào Wiki, bất đồng bộ qua `v2/tasks/:id`),
     `v1/nodes/search`. Mỗi nút có `node_type` (`origin | shortcut`) và **`obj_type`** nhận 7 loại:
     `doc | sheet | mindnote | bitable | file | docx | slides`.
2. **CloneBase có đối ứng không?** **CÓ — ĐÍNH CHÍNH [DOI-CHIEU-LARK.md](DOI-CHIEU-LARK.md):77!**
   - Tài liệu Lark cũ ghi `wiki` = *"Không có đối ứng"*.
   - Kiểm lại [DOI-CHIEU-TEST-KNOWLEDGE-CASE.md](DOI-CHIEU-TEST-KNOWLEDGE-CASE.md) §2 (đo từ mã),
     CloneBase **ĐÃ CÓ** kho tri thức trong phân hệ **`news`**:
     - `news_kb_categories`, **`news_kb_tree`** (cây phân cấp), `news_kb_articles` (`body_text` để tìm),
       `news_kb_versions` (phiên bản), **`news_kb_acks` (xác nhận đã đọc)**;
     - Cộng `news_library` (thư viện tài liệu có chỉ mục toàn văn `content_text` + `indexed_at`).
   - Điểm khác thật nằm ở chỗ: CloneBase tổ chức **một kho bài viết/tài liệu** có thêm xác nhận đã
     đọc (rất hợp phổ biến quy chế nhà nước), còn Lark Wiki cho tạo **nhiều không gian riêng** và
     gắn **nhiều loại đối tượng** (`doc`/`sheet`/`bitable`/`file`/`slides`) vào chung một cây qua
     `shortcut`.
3. **Khoảng cách đáng vá vs KHÔNG cần:**
   - **Đáng vá (T3, chi phí thấp):**
     - **Nút lối tắt (`shortcut`)** trong `news_kb_tree` và gắn được đối tượng từ `drive`/`tables`
       vào cây tri thức (cùng ý tưởng *"di chuyển/gắn từ Drive vào Wiki"* như `move_docs_to_wiki`).
     - **Cổng duyệt bài tri thức** (đã nêu ở `DOI-CHIEU-TEST-KNOWLEDGE-CASE.md` §2.2 — `news_kb_articles`
       hiện mặc định `'published'`).
     - **Tách quyền/thiết lập theo từng không gian/nhánh** (`create_setting`, `security_setting`,
       `comment_setting`) nếu nhiều cơ quan hoặc phòng ban muốn kho tri thức riêng.
   - **KHÔNG cần:** hỗ trợ `mindnote`/`slides` (CloneBase không có hai loại tài liệu đó).

## 2.9 `bitable` (`49`) + `base` (`3`) = **52 endpoint** — **NGOẠI LỆ LỚN NHẤT** (ưu tiên cao)

> Đo bổ sung ngày **30/12/2026** trực tiếp từ `bitable.ts` (592 KB) và `base.ts` (41 KB) của
> `larksuite/node-sdk` nhánh `main`.  
> **Trả lời thẳng câu hỏi cốt lõi:** **CÓ — `bitable` là nơi DUY NHẤT Lark thật sự mở việc DỰNG
> KHUÔN gần như trọn gói qua API.** Đây là **ngoại lệ lớn nhất** đối với kết luận *"API Lark chỉ
> phơi dữ liệu, giữ dựng khuôn ở hậu đài"* trong [BANG-DOI-CHIEU-CUOI.md](BANG-DOI-CHIEU-CUOI.md) §1.2.

#### Phân rã 24 / 52 endpoint (46,2%) TẠO / SỬA / XÓA KHUÔN qua API

| Nhóm khuôn | Số endpoint | Chi tiết endpoint (`bitable/v1` + `base/v2`) | Mức mở khuôn |
|---|---:|---|---|
| **Ứng dụng Base (`apps`)** | **3** | `POST /apps` · `POST /apps/:id/copy` · `PUT /apps/:id` | **Mở đầy đủ** (tạo & nhân bản Base) |
| **Bảng (`tables`)** | **5** | `POST /tables` · `POST /tables/batch_create` · `PATCH /tables/:id` · `DELETE /tables/:id` · `POST /tables/batch_delete` | **Mở đầy đủ** |
| **Trường & công thức (`fields`, `field_groups`)** | **4** | `POST /tables/:id/fields` · `PUT /tables/:id/fields/:id` · `DELETE /tables/:id/fields/:id` · `POST /tables/:id/field_groups` | **Mở đầy đủ** — **24 `ui_type`**; trong `field.create` có đủ **`formula_expression`**, `filter_info`, `back_field_name` (`DuplexLink`), `auto_serial`, `rating`, `allowed_edit_modes` |
| **Dạng xem (`views`)** | **3** | `POST /tables/:id/views` · `PATCH /tables/:id/views/:id` · `DELETE /tables/:id/views/:id` | **Mở đầy đủ** — 5 loại: `grid`, `kanban`, `gallery`, `gantt`, `form` |
| **Biểu mẫu (`forms`)** | **3** | `PATCH /tables/:id/forms/:id` · `PATCH /tables/:id/forms/:id/fields/:id` · `POST /tables/:id/forms/:id/upgrade` | **Sửa từng trường biểu mẫu** |
| **Vai trò phân quyền nâng cao (`roles`)** | **5** | `bitable/v1`: `POST/PUT/DELETE /roles` (`rec_rule` + `field_perm` + `block_roles`) · `base/v2`: `POST/PUT /roles` (thêm **`condition_groups`** lồng nhau) | **Mở đầy đủ** |
| **Dashboard (`dashboards`)** | **1** | `POST /dashboards/:id/copy` | **Chỉ sao chép** (không tạo khối biểu đồ mới) |
| **Cộng dựng khuôn** | **24 / 52** | *(trong đó **28/52** còn lại là đọc/CRUD bản ghi, gán thành viên vai trò, liệt kê & bật/tắt workflow)* | **46,2% bề mặt API là dựng khuôn** |

- **Hai thứ `bitable` VẪN giữ trong hậu đài:**
  1. Luật tự động hóa (`PUT /apps/:id/workflows/:id` **chỉ nhận `{ status }`** để bật/tắt, không tạo luật qua API).
  2. Thiết kế từng khối biểu đồ trong dashboard (`dashboards` chỉ có `GET` và `copy`).
- **Số lượng `ui_type` kiểm lại trực tiếp từ enum trong `bitable.ts`:** đúng **24 kiểu**
  (`Text`, `Barcode`, `Number`, `Progress`, `Currency`, `Rating`, `SingleSelect`, `MultiSelect`,
  `DateTime`, `Checkbox`, `User`, `GroupChat`, `Phone`, `Url`, `Attachment`, `SingleLink`,
  `Formula`, `DuplexLink`, `Location`, `CreatedTime`, `ModifiedTime`, `CreatedUser`,
  `ModifiedUser`, `AutoNumber`).

#### Đối chiếu với `tables` của CloneBase (sau khi thêm quyền dòng & quyền cột)

> **Nguồn kiểm chứng phía CloneBase:** đối chiếu trực tiếp bộ kiểm
> [test-row-col.js](../../../tests/contract/tables-quyen/test-row-col.js) *(được phép đọc chỉ-đọc ở
> Việc 1 đợt dài 2)* và [tables.md](tables.md); xem bản giao việc đầy đủ tại
> [TABLES-BAT-KIP-BITABLE.md](TABLES-BAT-KIP-BITABLE.md).

| Năng lực | Lark `bitable/v1` + `base/v2` | CloneBase `tables` |
|---|---|---|
| Tạo bảng / cột / biểu mẫu / view qua API | Đầy đủ (24/52 endpoint) | Có CRUD đầy đủ (26 tuyến — `DOI-CHIEU-API-TABLE.md`) |
| Số loại trường/cột | **24** (`ui_type`) | **14** (12 `TYPES` + `lookup`/`rollup` — `DOI-CHIEU-LARK.md` §4.2) |
| Công thức khi tạo cột | `property.formula_expression` | Có cột `formula`, 12 hàm + bí danh tiếng Việt (`DOI-CHIEU-LARK.md` §4.2) |
| **Phân quyền mức dòng** | `rec_rule.conditions[]` (`v1`) + **`condition_groups[]` lồng nhau** (`base/v2`) | **Backend đã xong & có test chống rò rỉ** (`PUT /api/tables/{id}/row-rules` phẳng `when[]` + `match: 'all'`, hỗ trợ `$my_dept`/`$me`/`_created_by`). Chưa có `condition_groups[]` lồng nhau và UI cấu hình. |
| **Phân quyền mức cột** | `field_perm: Record<string, number>` | **Backend đã xong & vá đủ đường vòng** (`column.options.acl` `{ editor, viewer: 'read'|'hidden' }`, che cả `/search`, `/export`, `/summary`, tệp, và lịch sử cột ẩn đã xóa). Chưa có UI cấu hình. |
| Liên kết 2 chiều (`DuplexLink`) | Có (`back_field_name`) | Chỉ 1 chiều `link` (`DOI-CHIEU-LARK.md` §4.3) |
| View Gantt / Lịch | Có `gantt`, **không** có `calendar` trong enum API | Có `calendar`, **chưa** có `gantt` |
| Nhóm trường / nhân bản cả Base / dashboard gắn trong bảng | Có (`field_groups`, `apps/:id/copy`, `dashboards`) | Chưa có |
| Lịch sử sửa bản ghi | Không thấy endpoint trong `bitable.ts` | Có `tbl_record_history` |

> **Ý nghĩa đối với kết luận dự án:** Trước đây `BANG-DOI-CHIEU-CUOI.md` §1.2 (và bản sửa 30/12)
> nhấn mạnh *"3 chỗ Lark chịu mở API đều là phần rẻ"*. Với `bitable` + `base/v2`, phát biểu đó
> **phải sửa thêm**: **`bitable` KHÔNG phải phần rẻ** — nó mở hẳn API tạo bảng, tạo **24 loại
> trường kể cả công thức & liên kết 2 chiều**, tạo dạng xem, và phân quyền dòng/cột lồng nhau.
> Tuy nhiên, đúng với đường chia tổng thể: `bitable` là **sản phẩm low-code bảng dữ liệu** riêng,
> còn lược đồ nhân sự/tổ chức/đánh giá/admin đa-tenant vẫn khóa kín 100% — và Lark vẫn **không bán**
> mô hình admin tổng phân cấp trên nhiều cơ quan (Y1–Y4).

---

## 2.10 Chín nhóm Lark còn lại (**320 endpoint**, đo 30/12/2026)

| Nhóm | Endpoint | Version | Phương thức HTTP | Dựng khuôn qua API? | Đối ứng CloneBase (ngoài vùng cấm) |
|---|---:|---|---|---|---|
| `approval` | **46** | `v4`: 46 | POST 32 · GET 11 · DELETE 3 | **Có (một phần):** `POST /v4/approvals` (đã đo sâu `DOI-CHIEU-LARK.md` §2; không dựng nhánh điều kiện qua API) | `requests` + `workflow` |
| `okr` | **37** | `v1`: 12 · `v2`: 25 | GET 18 · POST 6 · PUT 5 · PATCH 4 · DELETE 4 | **Không có trường/công thức** (`POST /v1/periods` sinh từ `period_rules`; CRUD mục tiêu/KR/căn chỉnh) | `goals` |
| `im` | **74** | `v1`: 61 · `v2`: 13 | POST 29 · GET 20 · PATCH 10 · DELETE 9 · PUT 6 | **Chỉ cấu hình UI nhóm:** `chat_tabs`, `menu_tree` (không có `custom_field`) | `chat` |
| `calendar` | **44** | `v4`: 44 | POST 26 · GET 10 · DELETE 6 · PATCH 2 | **Không** (thuần lịch, `freebusy`, `exchange_bindings`, `generate_caldav_conf`) | `meetings` + `booking` |
| `helpdesk` | **50** | `v1`: 50 | GET 20 · POST 17 · PATCH 7 · DELETE 5 · PUT 1 | **CÓ — CRUD trường tùy chỉnh:** `POST/PATCH/DELETE /v1/ticket_customized_fields` + `GET /v1/customized_fields` | *(không có đối ứng 1-1)* |
| `lingo` | **14** | `v1`: 14 | POST 6 · GET 5 · PUT 2 · DELETE 1 | **Không** (từ điển nội bộ: `entities`, `drafts`, `classifications`, `repos`) | *(không có đối ứng)* |
| `minutes` | **8** | `v1`: 8 | GET 5 · POST 3 | **Không** (ghi âm/biên bản họp tự động) | *(không có đối ứng)* |
| `search` | **15** | `v2`: 15 | POST 6 · GET 4 · DELETE 3 · PATCH 2 | **CÓ — CRUD lược đồ tìm kiếm:** `POST/PATCH/DELETE/GET /v2/schemas` + `data_sources` (8) | `core_search` *(một phần)* |
| `application` | **32** | `v5`: 2 · `v6`: 25 · `v7`: 5 | GET 13 · PATCH 8 · POST 8 · PUT 3 | **Cấu hình hiển thị & danh sách cho phép/chặn:** `PATCH /v6/applications/:id/visibility`, `POST .../check_white_black_list`, `PATCH /v7/.../config` | **A2** (`org.apps_use_allow` / `org.apps_use_block`) |
| **Tổng 9 nhóm** | **320** | | | **Thêm 2 chỗ CRUD lược đồ thật (`helpdesk`, `search`) + `approval` tạo mẫu + `application` visibility** | |

- **Điểm đáng chú ý nhất ở đợt 3:**
  1. **`helpdesk`** (`ticket_customized_fields`: `POST`, `PATCH`, `DELETE`, `GET`) và **`search`** (`v2/schemas`: `POST`, `PATCH`, `DELETE`, `GET`) là **hai bằng chứng ngược bổ sung** xác nhận việc mở API tạo lược đồ ở Lark rộng hơn nhiều so với 3 nhóm ban đầu (`corehr`/`performance`/`apaas`).
  2. **`application`** phơi đúng cơ chế **`check_white_black_list`** (allowlist/denylist) — khớp trực tiếp thiết kế **A2** (`org.apps_use_allow` / `org.apps_use_block`, chặn thắng cho phép) của CloneBase.
  3. **`calendar`** khớp lại con số **44** đã ghi trong `DOI-CHIEU-LARK.md`:78; `approval` **46**, `okr` **37**, `im` **74**, `helpdesk` **50** đều **khớp khít 100%**. *(Bốn nhóm trước chưa đếm trong `DOI-CHIEU-LARK.md` là `lingo` **14**, `minutes` **8**, `search` **15**, `application` **32** nay đã có số chính xác.)*

---

## 3. Bảng tổng hợp **19 nhóm Lark** đã đo trong tệp này (**980 endpoint**)

| Đợt | Nhóm | Endpoint | Khuôn hay dựng sẵn? | Đối ứng CloneBase | Xếp trụ (`BANG-DOI-CHIEU-CUOI`) |
|---|---|---:|---|---|---|
| 1 | `hire` | **182** (`v1`: 179, `v2`: 3) | Dựng sẵn + nội bộ GET-only + **eco CRUD trường** | *(vùng cấm, không mở chi tiết)* | T3 (thấp) |
| 1 | `vc` | **113** (34 AI) | Dựng sẵn + **biểu mẫu động có điều kiện** | `meetings` + `booking` | T2/T3 |
| 1 | `mail` | **107** | Dựng sẵn + CRUD mẫu/luật lọc | *(không có)* | Ngoài phạm vi |
| 1 | `task` | **80** | Dựng sẵn + **CRUD trường tùy chỉnh** | `tasks` | T3 (nhẹ) |
| 1 | `drive` | **64** | Dựng sẵn (lưu trữ & chia sẻ) | `drive` | T2/T3 |
| 1 | `sheets` | **27** (`v3`) | Khuôn lưới (API `v3`: góc nhìn & lọc) | `tables` (gần nhất) | T3 (nhẹ) |
| 1 | `docx` | **19** | Khuôn cây khối (59 loại khối/nhúng) | `drive_docs` (`docs` là công văn) | T3 (thấp) |
| 1 | `wiki` | **16** | Khuôn cây tri thức nhiều không gian | **`news` (`news_kb_*` + `news_library`)** | T3 (nhẹ) |
| 2 | `bitable` + `base` | **52** (49 + 3) | **KHUÔN MỞ TRỌN GÓI (24/52 = 46,2% tạo/sửa/xóa khuôn)** | **`tables`** | **T2 (ưu tiên cao)** |
| 3 | `approval` | **46** | Khuôn duyệt (`POST /approvals`, không nhánh qua API) | `requests` + `workflow` | T2/T3 |
| 3 | `okr` | **37** | Dựng sẵn (không trường/công thức) | `goals` | T3 |
| 3 | `im` | **74** | Dựng sẵn (+ cấu hình `chat_tabs`/`menu_tree`) | `chat` | T3 (thấp) |
| 3 | `calendar` | **44** | Dựng sẵn (`freebusy`, `exchange_bindings`) | `meetings` + `booking` | T3 |
| 3 | `helpdesk` | **50** | Dựng sẵn + **CRUD `ticket_customized_fields`** | *(không có đối ứng 1-1)* | Ngoài phạm vi |
| 3 | `lingo` | **14** | Dựng sẵn (từ điển nội bộ) | *(không có đối ứng)* | Ngoài phạm vi |
| 3 | `minutes` | **8** | Dựng sẵn (ghi âm/biên bản tự động) | *(không có đối ứng)* | Ngoài phạm vi |
| 3 | `search` | **15** | **CRUD `v2/schemas`** (lược đồ tìm kiếm) | `core_search` (một phần) | T3 |
| 3 | `application` | **32** | Cấu hình hiển thị **allow/deny** (`check_white_black_list`) | **A2** (`org.apps_use_allow`/`block`) | **T1 (tham khảo)** |
| | **TỔNG (19 nhóm)** | **980** | **6 chỗ mở CRUD khuôn/lược đồ: `bitable`+`base` (mạnh nhất), `task`, `vc`, `hire/eco_*`, `helpdesk`, `search` (+ `approval` tạo mẫu)** | | |

**Tác động lên hướng đi 3 trụ:** Không nhóm nào trong **19 nhóm** làm lung lay thứ tự **T1 → T2 → T3**
đã chốt trong [BANG-DOI-CHIEU-CUOI.md](BANG-DOI-CHIEU-CUOI.md) §4 (nền đa cơ quan có admin tổng
phân cấp và bật/tắt ứng dụng vẫn là rào chắn số 1 — không nhóm nào chứa cơ chế admin đa-tenant).
Tuy nhiên, **phát hiện `bitable`+`base` (24/52 = 46,2% dựng khuôn) ĐÃ sửa lại nhận định trung tâm**
*"các chỗ Lark chịu mở API đều là phần rẻ"* (xem §2.9 và §4).

---

## 4. Đính chính & phát hiện mới sau đợt đo này

1. **Tinh chỉnh [BANG-DOI-CHIEU-CUOI.md](BANG-DOI-CHIEU-CUOI.md) §1.2:** không phải mọi API Lark
   đều chỉ đọc khuôn. Có **6 chỗ mở CRUD khuôn/lược đồ** trong SDK: **`bitable`+`base` (24/52 =
   46,2% — KHÔNG phải phần rẻ: bảng, 24 kiểu trường gồm `Formula` & `DuplexLink`, view, biểu mẫu,
   phân quyền dòng/cột lồng nhau)**, `task/v2/custom_fields`, `vc/v1/reserve_configs/:id/form`,
   `hire/v1/eco_*_custom_fields`, `helpdesk/v1/ticket_customized_fields`, `search/v2/schemas`
   *(cộng `approval` tạo mẫu và `application` allow/deny)* — bên cạnh 11 endpoint nội bộ `GET`-only
   ở `hire/v1` xác nhận lại quy luật cũ đối với lược đồ lõi.
2. **Đính chính [DOI-CHIEU-LARK.md](DOI-CHIEU-LARK.md):77 (`wiki`):** không phải *"Không có đối
   ứng"* — CloneBase đã có `news_kb_categories`, `news_kb_tree`, `news_kb_articles`,
   `news_kb_versions`, `news_kb_acks`, và `news_library` trong phân hệ `news`.
3. **Cập nhật số liệu `hire`:** `hire.ts` trên `main` hiện có **182 endpoint** (`v1`: 179 khớp số
   cũ + `v2`: 3 endpoint mới).

---

## 5. Giới hạn của lần đo này

- **Chỉ đo khai báo SDK tĩnh**, chưa đo giao diện quản trị thực tế của Lark (không có tài khoản).
- **`sheets.ts`** trong `code-gen/projects/` chỉ chứa `v3` (27 endpoint), không có `v2` (nơi thường
  đặt đọc/ghi ô tính), nên mọi nhận định về `sheets` chỉ đúng trên phạm vi `v3` đã tải.
- **Không đọc mã nguồn CloneBase** (`crates/`, `server/`) để giữ cứng ranh giới lane Thiết kế; toàn
  bộ đối chiếu phía CloneBase dựa trên các tệp kiểm chứng trong `platform-rust/docs/` *(ngoại lệ
  chỉ-đọc duy nhất theo đề bài đợt dài 2: `tests/contract/tables-quyen/test-row-col.js`)*. Riêng danh
  sách 29 phân hệ được kiểm từ [DANH-SACH-TONG-HOAN-THANH.md](DANH-SACH-TONG-HOAN-THANH.md):58–86 thay
  vì mở `admin.rs`.
- **Chưa đo** các nhóm phụ còn lại ngoài 19 nhóm trên (như `meeting_room`, `workplace`, AI/security,
  `mail` sâu…).

---

## 6. Cách tái lập số liệu

```powershell
$dir = "<thu-muc-tam>"
@("hire","vc","mail","task","drive","sheets","docx","wiki",
  "bitable","base",
  "approval","okr","im","calendar","helpdesk","lingo","minutes","search","application") | ForEach-Object {
  Invoke-WebRequest `
    -Uri "https://raw.githubusercontent.com/larksuite/node-sdk/main/code-gen/projects/$_.ts" `
    -OutFile "$dir\$_.ts" -UseBasicParsing
}
# Dem cap (method, normalized_path) duy nhat bang regex:
#   \$\{this\.domain\}(/open-apis/[^`]+)`[^}]*?method:\s*"([A-Z]+)"
# roi chuan hoa :\w+ -> :id truoc khi loai trung.
# Ket qua kiem lai ngay 30/12/2026 (19 nhom = 980 endpoint):
#   Dot 1 (8 = 608): hire=182 (v1=179, v2=3), vc=113, mail=107, task=80,
#                    drive=64, sheets=27, docx=19, wiki=16.
#   Dot 2 (2 = 52):  bitable=49, base=3.
#   Dot 3 (9 = 320): approval=46, okr=37, im=74, calendar=44, helpdesk=50,
#                    lingo=14, minutes=8, search=15, application=32.
```
