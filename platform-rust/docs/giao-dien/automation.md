# Giao diện `automation` — Liên kết tự động : đối chiếu cũ ↔ `/ui` ↔ API

> Tệp cũ: public/js/modules/automation.js (474 dòng) · Tệp mới: platform-rust/web/src/views/AutomationView.vue (175 dòng) + views/automation/{RulesTab, RuleDrawer, RuleEditor, ActionEditor, RecipientEditor, RecipientList, FieldInput, RunsList, RunDrawer, TestModal, TemplatesTab}.vue + meta.js + api/automation.js (≈1.470 dòng) · Ngày lập: 24/12/2026 · chấm lại 25/12/2026 trên giao diện đã làm lại

## 1. Tóm tắt
- Số chức năng (dòng bảng mục 2): 46 · `/ui` đã Có: 46 · Một phần: 0 · Thiếu: 0 → mức phủ ≈ 100% (Có = 1, Một phần = 0,5) — chấm lại 25/12/2026
- **Phân hệ này đã dựng xong gần như trọn vẹn.** Trình soạn luật có đủ ba khối Khi – Và – Thì, cả 6 loại hành động (tạo công việc, gửi thông báo, thao tác phiếu quy trình, tạo bản ghi bảng dữ liệu, nhắn vào kênh, gọi webhook kèm nút xem khóa ký), bộ chọn người nhận đủ 7 kiểu và khối tra biến đổi theo sự kiện. Mọi lỗi nêu trong bản chấm 24/12 (đọc sai `rows`, sai `events[].name`, mặc định `timeoff.created`, `kind: 'field'`, nhãn trạng thái sai) đều đã hết.
- Bộ lọc tab Nhật ký đã nằm trên địa chỉ (`rstatus`, `rrule`, `revent`, `rfrom`, `rto`, `rpage`); tab, mã luật, mã lần chạy cũng vậy, và `/automation/rules/:id`, `/automation/runs/:id` có chuyển hướng.
- **Khác biệt về hình thức so với mô tả cũ (không tính là thiếu):** chi tiết luật và chi tiết lần chạy làm bằng **ngăn kéo** (`?rule=`, `?run=`) thay vì trang riêng; Sửa / Nhân bản / Xóa nằm ở **chân ngăn kéo** thay vì menu ⋯ trên dòng; khối tra biến là danh sách liệt kê, chưa bấm-để-chèn.
- Việc còn lại chỉ là cải tiến trình bày (mục 5), không phải khoảng thiếu chức năng so với giao diện cũ.

## 2. Bảng chức năng (theo giao diện cũ)

| # | Nhóm / màn hình | Chức năng (người dùng làm được gì) | API (METHOD đường-dẫn) | `/ui` | Ghi chú cho người dựng |
|---|---|---|---|---|---|
| 1 | Trang chính | Tiêu đề, đoạn mô tả (luật chạy dưới danh nghĩa người lưu, không vượt quyền người đó), nút **Tạo luật** | — | **Có** | |
| 2 | Trang chính | 3 tab: **Luật** · **Nhật ký thực thi** (kèm số đỏ = số lần chạy lỗi + lỗi một phần) · **Mẫu luật dựng sẵn** | GET /api/automation/runs?size=1 (lấy `counts`) | **Có** — 3 tab, số trên tab Nhật ký = `counts.failed + counts.partial` | Số trên tab = `counts.failed + counts.partial`. |
| 3 | Luật – danh sách | Tìm theo tên luật (không phân biệt dấu, có trễ gõ) | GET /api/automation/rules?q= | **Có** (lọc phía trình duyệt, bỏ dấu bằng `normText`) | Máy chủ tìm trong tên, mô tả, nhãn sự kiện. |
| 4 | Luật – danh sách | Lọc theo sự kiện | GET /api/automation/rules?event= | **Có** | Danh mục sự kiện lấy từ `meta.events[].name/label`. |
| 5 | Luật – danh sách | Lọc Đang bật / Đang tắt | GET /api/automation/rules?enabled=1\|0 | **Có** (lọc phía trình duyệt) | |
| 6 | Luật – danh sách | Bảng: Tên + mô tả · **Khi** (nhãn sự kiện) · **Thì** (tên từng hành động) · Trạng thái · Số lần chạy + số lỗi · Lần gần nhất + kết quả · Chạy dưới danh nghĩa | GET /api/automation/rules | **Có** — đủ Tên + mô tả, Khi, Thì, Trạng thái, Số lần chạy + lỗi, Lần gần nhất + kết quả, Chạy dưới danh nghĩa | Trường: `name`, `description`, `event`, `event_label`, `actions[].type`, `enabled`, `run_count`, `fail_count`, `last_run_at`, `last_status`, `run_as_name`. Tên hành động: `meta.actions[type]`. Máy chủ xếp luật đang bật lên trước. |
| 7 | Luật – danh sách | Bật / Tắt nhanh một luật | POST /api/automation/rules/{id}/toggle `{ enabled }` | **Có** — nút Bật / Tắt ngay trên dòng và trong ngăn chi tiết | Trả `{ ok, enabled }`. Bật thất bại với 400 nếu người chạy luật đã mất quyền/ngừng hoạt động — hiện nguyên thông điệp. |
| 8 | Luật – danh sách | Menu ⋯ → **Sửa luật** (mở trình soạn) | GET /api/automation/rules/{id} · PUT /api/automation/rules/{id} | **Có** — nút "Sửa luật" ở chân ngăn chi tiết (không làm menu ⋯ trên dòng) | Lưu lại sẽ đổi "người chạy luật" thành người vừa lưu. |
| 9 | Luật – danh sách | Menu ⋯ → **Nhân bản** (bản sao luôn ở trạng thái tắt, chuyển sang trang bản sao) | POST /api/automation/rules/{id}/duplicate → `{ id }` | **Có** — nút "Nhân bản" ở chân ngăn chi tiết, xong thì mở bản sao | Máy chủ kiểm lại từng hành động theo quyền người nhân bản; có thể trả 400/403. |
| 10 | Luật – danh sách | Menu ⋯ → **Xóa luật** (hỏi xác nhận; nhật ký vẫn giữ) | DELETE /api/automation/rules/{id} | **Có** — nút "Xóa luật" ở chân ngăn chi tiết, có hộp xác nhận | |
| 11 | Luật – chi tiết | Mở trang chi tiết một luật (bấm dòng hoặc tên) | GET /api/automation/rules/{id} | **Có** — ngăn chi tiết rộng 860px, mã luật nằm trên địa chỉ (`?rule=`); `/automation/rules/:id` được chuyển hướng về đó | Đường dẫn riêng `/automation/rules/:id`. 404 "Không tìm thấy luật". |
| 12 | Luật – chi tiết | Khối **Nội dung luật** viết bằng chữ: Khi <nhãn sự kiện> · Và <điều kiện ghép VÀ/HOẶC> · Thì 1. … 2. … | GET /api/automation/rules/{id} · GET /api/automation/meta | **Có** — `conditionText` / `actionText` trong `views/automation/meta.js` diễn giải điều kiện và hành động bằng chữ | Cần hàm diễn giải: điều kiện từ `conditions.{match, groups[].{match, items[].{source, field, op, value}}}`; hành động từ `actions[].{type, config}`; tên người/phòng/vai trò/bảng/kênh lấy từ danh bạ và `meta`. |
| 13 | Luật – chi tiết | Khối **Thông tin**: chạy dưới danh nghĩa ai · số lần chạy (thành công / lỗi) · số sự kiện không khớp điều kiện · số lần bỏ qua do không có quyền xem · số lần bỏ qua chống vòng lặp · sự kiện gần nhất · người tạo, người sửa cuối | GET /api/automation/rules/{id} | **Có** | `run_as_name`, `run_count`, `success_count`, `fail_count`, `nomatch_count`, `denied_count`, `loop_skip_count`, `last_event_at`, `created_by_name`, `created_at`, `updated_by_name`, `updated_at`. |
| 14 | Luật – chi tiết | Dải cảnh báo khi người chạy luật không còn hợp lệ, hướng dẫn mở Sửa và lưu lại | GET /api/automation/rules/{id} | **Có** | `run_as_ok === false` → hiện `run_as_error`. |
| 15 | Luật – chi tiết | Nhật ký thực thi **của riêng luật này** ngay dưới chi tiết | GET /api/automation/runs?rule_id= | **Có** — dùng lại `RunsList` với `rule-id`, tự ẩn cột "Luật" | Dùng lại thành phần danh sách lần chạy, ẩn cột "Luật". |
| 16 | Trình soạn | Tạo luật mới: tên (≤200), mô tả (≤1000), ô "Bật luật sau khi lưu" | POST /api/automation/rules → `{ id }` | **Có** | Thân: `{ name, description, event, enabled, template_key?, conditions, actions[] }`. Tối đa 500 luật. Lưu xong chuyển sang trang chi tiết luật. |
| 17 | Trình soạn | Chọn **sự kiện** theo nhóm (Công việc, Đề xuất, Quy trình, Văn bản, Ký số, Nghỉ phép, Lịch họp, Tiếp công dân, Bồi thường GPMB, Bảng dữ liệu); hiện "Đối tượng đọc lại: …" hoặc "sự kiện này chỉ có dữ liệu đi kèm" | GET /api/automation/meta | **Có** — ô chọn chia nhóm, dùng `events[].name`, kèm dòng "Đối tượng đọc lại: …" | `meta.events[]` = `{ name, label, group, fields[], object: { label, fields[] } \| null }`. Dùng `name` làm giá trị. Sự kiện nhóm công dân/GPMB không có đối tượng đọc lại (bảo vệ dữ liệu cá nhân). |
| 18 | Trình soạn | **Điều kiện**: thêm/bỏ nhóm; trong nhóm thêm/bỏ dòng; chọn VÀ/HOẶC ở hai cấp (giữa các nhóm, trong nhóm); mỗi dòng: nguồn (dữ liệu sự kiện / đối tượng đọc lại) · tên trường (có gợi ý) · toán tử · giá trị | (thuộc thân POST/PUT rules) | **Có** | Toán tử từ `meta.ops` (bằng, khác, có chứa, không chứa, lớn/nhỏ hơn, ≥, ≤, để trống, có giá trị); `empty`/`not_empty` ẩn ô giá trị. Không có nhóm nào = chạy với mọi sự kiện. Gợi ý trường: `event.fields` và `event.object.fields`. |
| 19 | Trình soạn | **Chuỗi hành động**: thêm, bỏ, đổi thứ tự lên/xuống, đổi loại hành động | (thuộc thân POST/PUT rules) | **Có** | Loại lấy từ `meta.actions` (6 loại). Giữ `id` của hành động cũ khi sửa (cần cho việc giữ khóa webhook). |
| 20 | Trình soạn – hành động | **Tạo công việc**: tiêu đề*, mô tả, người chủ trì*, hạn (không đặt / sau N ngày làm việc / theo trường ngày trong dữ liệu), độ ưu tiên, người theo dõi | (thuộc thân rules) | **Có** | `config: { title, description, assignee, due: { kind: none\|days\|var, days?, field? }, priority: low\|normal\|high\|urgent, followers[] }`. Nếu `meta.has.can_task === false` hiện cảnh báo "không có quyền giao việc nên không lưu được". |
| 21 | Trình soạn – hành động | **Gửi thông báo**: danh sách người nhận*, tiêu đề*, nội dung, đường dẫn khi bấm (để trống = mở đối tượng của sự kiện) | (thuộc thân rules) | **Có** | `config: { recipients[], title, body, link }`; `link` là đường dẫn nội bộ bắt đầu bằng `/`. |
| 22 | Trình soạn – hành động | **Thao tác phiếu quy trình**: chuyển bước kế / trả về bước trước / hoàn thành / đánh dấu thất bại (kèm lý do*), mã phiếu (mặc định `{{id}}`), ghi chú | (thuộc thân rules) | **Có** — có cả ô "Người xử lý bước sau" | `config: { op: advance\|rollback\|complete\|fail, job, note, reason }`. Ẩn/cảnh báo khi `meta.has.workflow === false`. Máy chủ còn nhận `assignee` (người xử lý bước sau) — giao diện cũ chưa có ô này. |
| 23 | Trình soạn – hành động | **Tạo bản ghi bảng dữ liệu**: chọn bảng (chỉ bảng người dùng có quyền biên tập), nhập giá trị cho từng cột (hằng hoặc biến) | GET /api/tables/{id} (lấy cột) | **Có** | Danh sách bảng: `meta.tables[]`. Bỏ cột kiểu công thức và tệp. `config: { table_id, values: [{ col_id, value }] }`. Cột chính/bắt buộc đánh dấu *. |
| 24 | Trình soạn – hành động | **Gửi tin vào kênh Tin nhắn**: chọn kênh (chỉ nhóm mà người dùng là thành viên), nội dung* | (thuộc thân rules) | **Có** | `meta.conversations[]`; `config: { conversation_id, body }`. |
| 25 | Trình soạn – hành động | **Gọi webhook ngoài**: địa chỉ*, khóa ký (để trống = tự sinh / giữ nguyên), danh sách trường bổ sung khóa–giá trị; dòng hướng dẫn cách máy nhận kiểm chữ ký | (thuộc thân rules) | **Có** | `config: { url, secret, fields: [{ key, value }] }`. Khi đọc lại, máy chủ trả `secret: ''` và `secret_set: true/false`. Máy chủ chặn địa chỉ nguy hiểm (trả 400). |
| 26 | Trình soạn – hành động | Nút **Xem khóa** ký webhook đã lưu (sao chép vào bộ nhớ tạm) | GET /api/automation/rules/{id}/secret?action=<id hành động> → `{ secret }` | **Có** | Mỗi lần xem được ghi nhật ký kiểm toán. Chỉ hiện khi `secret_set` và luật đã lưu. |
| 27 | Trình soạn | **Bộ chọn người nhận/người chủ trì** 7 kiểu: người cụ thể · phòng (trưởng phòng hoặc toàn bộ) · vai trò · người trong dữ liệu sự kiện · trưởng phòng của người đó · lãnh đạo phụ trách của người đó · trưởng phòng theo mã phòng trong dữ liệu | GET /api/directory/users, /api/directory/departments (Node proxy) · `meta.roles` | **Có** — `RecipientEditor` đủ 7 kiểu, dùng chung `UserSelect` / `DeptSelect` | Dạng: `{ kind: 'user', id }`, `{ kind: 'dept', id, scope: 'head'\|'all' }`, `{ kind: 'role', code }`, `{ kind: 'var'\|'var_head'\|'var_leader'\|'var_dept', field }` (vd `actor_id`, `requester_id`, `obj.created_by`). |
| 28 | Trình soạn | Bảng tra **biến** dùng trong tiêu đề/nội dung, đổi theo sự kiện đang chọn; hai bộ lọc đổi mã người thành tên và định dạng ngày | GET /api/automation/meta | **Có** — khối "Biến dùng trong tiêu đề, nội dung" đổi theo sự kiện; chưa bấm-để-chèn | `{{id}}`, `{{title}}`, `{{actor_id}}`, `{{actor_name}}`, các trường sự kiện, `{{obj.<trường>}}`, chung: `{{event_label}}`, `{{rule_name}}`, `{{link}}`, `{{today}}`, `{{now}}`; lọc `\|name`, `\|date`. Nên làm bộ chèn biến bấm-để-chèn. |
| 29 | Trình soạn | **Chạy thử ngay khi đang soạn** (luật chưa lưu) | POST /api/automation/test `{ rule, payload }` | **Có** | Chỉ đánh giá, không thực hiện hành động. |
| 30 | Chạy thử | Hộp thoại chạy thử: nạp **dữ liệu sự kiện mẫu** (lấy từ bản ghi mới nhất), cho sửa JSON | GET /api/automation/sample?event= | **Có** | 400 nếu sự kiện không hợp lệ. Báo lỗi khi JSON sai cú pháp. |
| 31 | Chạy thử | **Đánh giá**: hiện Khớp / Không khớp, chạy dưới danh nghĩa ai, tình trạng đối tượng đọc lại, bảng từng điều kiện (giá trị thực tế, Đúng/Sai), xem trước từng hành động sau khi thay biến | POST /api/automation/rules/{id}/test `{ payload }` | **Có** | Trả `{ matched, conditions[{ group, source, field, op, value, actual, ok }], object: { status: ok\|none\|missing\|denied, label }, preview[{ label, title?, assignee?, recipients?, body?, values?, url?, data?, error? }], run_as, run? }`. |
| 32 | Chạy thử | **Chạy thật với dữ liệu này** (hỏi xác nhận) rồi dẫn tới lần chạy vừa tạo | POST /api/automation/rules/{id}/test `{ payload, execute: true }` | **Có** | Kết quả có thêm `run: { runId, status, reason }`. Chỉ cho luật đã lưu. |
| 33 | Nhật ký | Danh sách lần chạy: thời điểm · luật · sự kiện (+ "Chuỗi cấp N") · kết quả (+ "Đã chạy lại") · lý do/lỗi · nguồn kích hoạt + người chạy · thời gian (ms) | GET /api/automation/runs?page=&size=30 | **Có** — đọc `rows`, nhãn trạng thái đủ 5 mức, cột `started_at` | Đọc `rows`. Trường: `id`, `rule_id`, `rule_name`, `event_label`, `depth`, `status`, `retried_at`, `reason`, `trigger` (`event`/`manual`/`retry`), `run_as_name`, `started_at`, `duration_ms`. Trạng thái: `success` Thành công · `partial` Lỗi một phần · `failed` Lỗi · `skipped` Bỏ qua · `running` Đang chạy. |
| 34 | Nhật ký | Lọc theo trạng thái | GET /api/automation/runs?status= | **Có** | |
| 35 | Nhật ký | Lọc theo luật | GET /api/automation/runs?rule_id= | **Có** — lọc theo luật, sự kiện và khoảng ngày | Máy chủ còn nhận `event`, `from`, `to` (ngày) — giao diện cũ chưa dùng, nên thêm lọc khoảng ngày. |
| 36 | Nhật ký | Dải huy hiệu đếm theo trạng thái | GET /api/automation/runs → `counts` | **Có** | `counts` không bị ảnh hưởng bởi lọc `status` (để luôn thấy đủ các nhóm). |
| 37 | Nhật ký | Phân trang + nút Tải lại | GET /api/automation/runs?page=&size= | **Có** | `total`, `page`, `size` (tối đa 200). |
| 38 | Nhật ký – chi tiết | Trang chi tiết lần chạy: **kết quả từng hành động** (đạt/lỗi, thông điệp, nút "Mở" tới đối tượng vừa tạo) | GET /api/automation/runs/{runId} | **Có** — ngăn chi tiết lần chạy, nút "Mở" chỉ hiện khi đường dẫn có trang tương ứng (`canOpen`) | `results[]` = `{ type, ok, message, ref: { link } }`. Không có kết quả thì hiện `reason`. Đường dẫn riêng `/automation/runs/:id`. |
| 39 | Nhật ký – chi tiết | Khối **dữ liệu sự kiện** (JSON đã rút gọn, bỏ trường nhạy cảm) + nút sao chép | GET /api/automation/runs/{runId} | **Có** | `payload`. |
| 40 | Nhật ký – chi tiết | Khối thông tin: luật, sự kiện (nhãn + mã), kích hoạt bởi ai, chạy dưới danh nghĩa, cấp trong chuỗi + "sau luật …", bắt đầu/kết thúc/thời lượng, lý do, "chạy lại của #…", danh sách các lần chạy lại | GET /api/automation/runs/{runId} | **Có** | `triggered_by_name`, `depth`, `chain_names[]`, `finished_at`, `retry_of`, `retries[{ id, status }]`. |
| 41 | Nhật ký – chi tiết | **Chạy lại hành động lỗi** | POST /api/automation/runs/{runId}/retry → `{ runId, status, … }` | **Có** — hiện với cả `failed` và `partial`, khi chưa chạy lại và luật còn tồn tại | Điều kiện hiện nút: `status` là `failed` hoặc `partial`, `retried_at` rỗng, `rule_exists`. Xong thì chuyển tới lần chạy mới. |
| 42 | Nhật ký – chi tiết | Nút **Xem luật** từ lần chạy | — | **Có** | Ẩn khi `rule_exists === false` (luật đã xóa). |
| 43 | Mẫu luật | Lưới thẻ mẫu: tiêu đề, mô tả, tóm tắt Khi / Điều kiện / Thì | GET /api/automation/templates | **Có** | Trả mảng `{ key, title, description, rule: { event, conditions, actions } }`. |
| 44 | Mẫu luật | **Dùng mẫu này** → mở trình soạn đã điền sẵn để xem lại người nhận, điều kiện rồi lưu | (lưu bằng POST /api/automation/rules, gửi kèm `template_key`) | **Có** | Không có tuyến "tạo từ mẫu" riêng; làm ở phía giao diện. Một số mẫu để trống người/kênh (`id: null`) — buộc người dùng chọn trước khi lưu. |
| 45 | Chung | Màn "không có quyền" khi thiếu `automation.manage` | mọi tuyến trả 403 | **Có** — `StateView` trạng thái `forbidden` | Thông điệp: "bạn không có quyền dùng chức năng này". Nên ẩn mục khỏi thanh điều hướng hoặc hiện trang giải thích. |
| 46 | Chung | Tab và bộ lọc nằm trên địa chỉ (`?tab=runs`, `?status=`, `?rule_id=`); liên kết sâu tới luật và lần chạy | — | **Có** (dùng `useUrlState` trong `RunsList.vue` cho `rstatus`, `rrule`, `revent`, `rfrom`, `rto`, `rpage`) | Thông báo/nhật ký ở phân hệ khác có thể dẫn tới `/automation/runs/:id`. |

**Điều cần biết thêm về máy chủ**
- Cả 13 tuyến `/api/automation/*` do Rust phục vụ (không tuyến nào chuyển tiếp Node). Yêu cầu ghi cần tiêu đề `X-Requested-With` (thiếu → 403).
- `GET /api/automation/meta` trả: `events`, `ops`, `actions`, `roles`, `conversations`, `tables`, `has: { tasks, workflow, chat, tables, can_task }`, `max_depth` (= 3), `listen_mode` (`onAny` / `none` — khi `none` luật sẽ không tự chạy theo sự kiện; nên hiện cảnh báo).
- Luật chạy bằng quyền của **người lưu gần nhất**; khi người đó mất quyền, luật bị bỏ qua và ghi lý do. Chuỗi luật gọi nhau tối đa 3 cấp.
## 3. Màn hình và bố cục nên có

1. **Trang Liên kết tự động** (`/automation`) — đầu trang + nút Tạo luật + 3 tab.
   - *Tab Luật*: thanh lọc (tìm, sự kiện, bật/tắt) → bảng luật với công tắc bật/tắt ngay trên dòng và menu ⋯ (Sửa, Chạy thử, Nhân bản, Nhật ký, Xóa). Trạng thái rỗng gợi ý sang tab Mẫu.
   - *Tab Nhật ký thực thi*: lọc trạng thái + luật + khoảng ngày, dải đếm theo trạng thái, bảng lần chạy, phân trang.
   - *Tab Mẫu luật dựng sẵn*: lưới thẻ 2 cột, mỗi thẻ có tóm tắt Khi/Điều kiện/Thì và nút "Dùng mẫu này".
2. **Trang chi tiết luật** (`/automation/rules/:id`) — đầu trang (tên, huy hiệu bật/tắt, nút Chạy thử, Bật/Tắt, Khác, Sửa luật) → dải cảnh báo người chạy luật (nếu có) → hai thẻ cạnh nhau "Nội dung luật" (Khi/Và/Thì) và "Thông tin" (bộ đếm) → nhật ký thực thi của luật.
3. **Trình soạn luật** (hộp thoại cỡ rất lớn hoặc trang riêng) — bố cục dọc theo luồng: Tên + bật/tắt + mô tả → khối **Khi** (chọn sự kiện theo nhóm) → khối **Và** (các nhóm điều kiện) → khối **Thì** (các thẻ hành động xếp dọc, mỗi thẻ có ô chọn loại, nút lên/xuống/bỏ, form riêng theo loại) → bảng tra biến. Chân: Chạy thử (trái), Hủy, Lưu luật. Theo đặc tả kiểu Lark nên vẽ thành các khối nối nhau bằng đường dọc, có nút "+ Thêm hành động" giữa các khối.
4. **Hộp thoại Chạy thử** — ô JSON dữ liệu mẫu → nút Đánh giá → vùng kết quả (Khớp/Không khớp, bảng điều kiện, thẻ xem trước từng hành động) → nút "Chạy thật với dữ liệu này" (màu cảnh báo, có xác nhận).
5. **Trang chi tiết lần chạy** (`/automation/runs/:id`) — cột chính: kết quả từng hành động + khối dữ liệu sự kiện; cột phụ: thông tin lần chạy; đầu trang có nút Xem luật và Chạy lại hành động lỗi.
6. **Màn không có quyền** — giải thích cần quyền quản lý liên kết tự động.

## 4. Base / Lark có mà hệ thống CHƯA có (cả máy chủ lẫn giao diện)

### Khảo sát trực tiếp Base Process, 28/12/2026 — P1 đến P6

Nguồn: `docs/07-KHAO-SAT-BO-SUNG-5-UNG-DUNG.md` (xem trên trình duyệt, chỉ đọc).
Base Process đang chạy thật: **36 người dùng, 13 quy trình**, gồm việc lõi của cơ quan
(dự toán bồi thường, giải ngân vốn, phân bổ dự toán, trình ký văn bản, thanh toán hợp đồng).
Bản vẽ và đặc tả cho P1–P4 đã có: `mockups/automation-builder.html`,
`automation-runs.html`, `automation-steps.html`, `docs/lark/automation-flow-builder.md`.

| Mục | Chỗ thiếu | Mức cần | Trạng thái |
|---|---|---|---|
| **P1** | Trình dựng luồng dạng đồ thị khối, kéo thả, nối cổng ra sang cổng vào | **Cao** | Đã có bản vẽ + đặc tả, chưa viết mã. `auto_rules` chưa có chỗ lưu tọa độ khối và cạnh nối |
| **P2** | Sự kiện "chuyển tiếp việc" (`workflow.forwarded`) — Base có cổng `jobForwarded` | Vừa | Chưa có |
| **P3** | Thẻ **Luồng thất bại** riêng, lọc theo luồng và trạng thái | Vừa | Hiện chỉ có danh sách chạy chung; đây là màn người quản trị mở hằng ngày |
| **P4** | Theo dõi **từng bước** thực thi, xem dữ liệu vào / ra của mỗi bước | Vừa | Kết quả bước nằm trong mảng JSON `auto_runs.results`, chưa lọc và phân trang được |
| **P5** | Gửi dữ liệu ra hệ thống ngoài ("Service đầu ra" của Base) | — | **Đã có**: hành động `webhook` gọi webhook ngoài, ký HMAC-SHA256 |
| **P6** | Khối Công việc làm nguồn kích hoạt | — | **Đã có**: `task.created`, `task.done` |


### Chấm lại 28/12/2026 11:02

| Mục | Trạng thái | Ghi chú |
|---|---|---|
| T2 – kịch bản liên ứng dụng | **Xong** | Đã bấm cả 11 mẫu tới trình sửa; 8 mẫu lưu ngay, 3 mẫu đòi chọn người, kênh hoặc địa chỉ webhook rồi mới lưu. |
| T3 – dùng kết quả bước trước | **Xong** | Đã chạy thật luật theo lịch: bước 2 nhận đúng số, liên kết, thông báo của bước 1. Chỉ luật do Rust thực thi. |

*Bảng bên dưới là bản đối chiếu cũ, giữ để tra cứu.*

> Gói 8 (25/12/2026): phần lớn mục dưới đây đã làm. Xem bảng "Trạng thái gói 8" trong `BASE-LARK-CON-THIEU.md`; bảng cũ bên dưới giữ để đối chiếu.

| Chức năng | Nguồn (Base app / Lark) | Mức cần | Ghi chú |
|---|---|---|---|
| Kích hoạt **theo lịch** (mỗi sáng thứ Hai, cuối tháng) và **nhắc trước hạn N ngày** trên cột ngày của bảng dữ liệu / công việc | Lark Automation | Cao | Máy chủ chỉ có kích hoạt theo sự kiện. Nhắc hạn (gói thầu, hợp đồng, nghiệm thu) là nhu cầu thường xuyên của Ban. |
| Bộ **kịch bản liên ứng dụng dựng sẵn** phong phú (tuyển dụng → tiếp nhận, nhân sự → đề xuất, v.v.) | Base (nhóm bài tích hợp API/Webhook) | Vừa | Hiện có 6 mẫu; máy chủ là bộ máy luật tổng quát nên chỉ cần bổ sung mẫu. |
| **Nhận webhook từ ngoài** làm nguồn kích hoạt (có mã xác thực, giới hạn tần suất) | Lark Automation | Thấp | Chưa có ở máy chủ; cơ quan nhỏ ít hệ thống ngoài gọi vào. |
| Trình dựng luồng **trực quan dạng khối** nối dọc, bước sau dùng được kết quả bước trước làm biến | Lark Automation | Vừa | Phần bố cục khối làm được ngay ở giao diện; phần "biến đầu ra của bước trước" cần máy chủ hỗ trợ. |
| Hành động gửi **thẻ tương tác** vào kênh tin nhắn (có nút mở phiếu / xác nhận) | Lark Bot | Vừa | Hiện chỉ gửi tin văn bản. |
| Nhật ký theo **từng bước** có thời lượng riêng, chạy lại riêng từng bước | Lark Automation | Thấp | Hiện đã có kết quả từng hành động và chạy lại các hành động lỗi của cả lần chạy — đủ dùng. |
| Thêm sự kiện nguồn: đơn nghỉ **mới tạo**, công việc **sắp/quá hạn**, đề xuất **quá hạn duyệt**, tài sản, đặt phòng… | Base / Lark | Vừa | Danh mục hiện có 19 sự kiện; chưa có sự kiện "quá hạn". |

## 5. Thứ tự làm đề nghị

1. Trình bày trình soạn theo khối nối dọc kiểu Lark.
2. Bấm-để-chèn biến trong trình soạn (dòng 28).
