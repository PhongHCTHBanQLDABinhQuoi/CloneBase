# Đo API công khai của Base (11 phân hệ) ↔ CloneBase

> Đo ngày **30/12/2026**. Thực hiện đúng phương pháp đã dùng với Lark ở
> [DOI-CHIEU-LARK-CON-LAI.md](DOI-CHIEU-LARK-CON-LAI.md).  
> **Nguồn đo duy nhất về Base:** các bộ **Postman Public API chính thức** liệt kê tại
> `help.base.vn/.../63000258324-base-public-api` (tải trực tiếp JSON qua
> `https://documenter.gw.postman.com/api/collections/<id>?segregateAuth=true&versionTag=latest` —
> **không đăng nhập, không chạm hệ thống Base đang chạy thật của Ban QLDA**).  
> **Phạm vi:** đúng 11 phân hệ được giao. **Không** đụng tới dân cư, GPMB, nhân sự, tiền lương,
> tuyển dụng (cả mã lẫn tài liệu).  
> **Nguồn CloneBase:** đối chiếu bằng các tài liệu kiểm chứng sẵn có trong
> `platform-rust/docs/giao-dien/` (không mở `crates/`, `server/`, `data/`, `.env`).

---

## 0. Bảng tổng hợp — nhìn một lần thấy bức tranh

| # | Phân hệ Base | Đối ứng CloneBase | Endpoint công khai Base | Tạo/sửa **khuôn** qua API | Ghi / Xóa dữ liệu | Nguồn Postman công khai | Ghi chú nhanh / đính chính |
|---|---|---|---:|---:|---|---|---|
| 1 | **Base Table** | `tables` | **3** | **0** | Ghi 2 / Xóa 0 | `1345096/2sB3QCSYsG` | Không có liệt kê bảng hay đọc cột; tài liệu chỉ cách mở F12 lấy ID |
| 2 | **Base Workflow** | `workflow` | **14** | **0** | Ghi 5 / Xóa 0 | `1345096/SWE84Hd1` | **Đính chính:** tài liệu cũ ghi *12*, thực tế là **14** |
| 3 | **Base Request** | `requests` | **10** | **0** | Ghi 3 / Xóa 0 | `1345096/SzzheyWQ` | **Đính chính:** tài liệu cũ ghi *9*, thực tế là **10** |
| 4 | **Base Wework** | `tasks` | **33** | **0** *(3 tạo vật chứa)* | Ghi ~20 / Xóa 1 (`dept`) | `1345096/SztA68Az` | Không tạo trường tùy chỉnh, không xóa việc/dự án, không tạo việc con |
| 5 | **Base Goal** | `goals` | **23** | **0** *(tạo kỳ/mục tiêu/KR)* | Ghi 13 / Xóa 0 | `11329832/TzecE5zg` | **0 endpoint sửa/xóa**; không hở metric hay công thức |
| 6 | **Base Drive** | `drive` | **0** | **0** | — | *(không có collection)* | Không có bộ API công khai độc lập trong mục lục Base |
| 7 | **Base Meeting** | `meetings` | **3** | **0** | Ghi 0 / Xóa 0 | `1345096/2sA3kbfy2n` | 100% chỉ đọc |
| 8 | **Base Booking** | `booking` | **4** | **0** | Ghi 0 / Xóa 0 | `14010308/2s93K1oKD6` | 100% chỉ đọc; riêng `booking/list` dùng `access_token_v2` |
| 9 | **Base Asset** | `assets` | **17** | **0** | Ghi 3 (webhook) / Xóa 0 | `26402107/2s9YsGiYxE` *(mục 5)* | Đọc 14 `extapi/v1` + ghi 3 `/webhook/asset/*` |
| 10 | **Base Inside** | `news` (+ `chat` ngoài API) | **8** | **0** | Ghi 2 / Xóa 0 | `14010308/2s93CKPZyM` | `extapi/v2`; 2 `POST` tạo tin/bài + 6 `GET` đọc |
| 11 | **Base Knowledge** | `news` (`news_kb_*` + `news_library`) | **0** | **0** | — | *(không có collection)* | Không có bộ API công khai độc lập trong mục lục Base |
| | **TỔNG** | | **115** | **0 / 115 (0%)** | | **9/11 có Postman** | **0 endpoint tạo trường, công thức, biểu mẫu, hay bước quy trình** |

### Hai câu trả lời thẳng cho HCTH trước khi vào chi tiết

1. **Vì sao không thể trả lời *"còn bao nhiêu % so với Base"* bằng số endpoint API?**  
   Vì bề mặt API công khai của Base **rất mỏng**: 11 phân hệ cộng lại chỉ có **115 endpoint**
   (`Drive` và `Knowledge` = **0**, `Table` = **3**, `Meeting` = **3**, `Booking` = **4**, `Inside` = **8**).
   Nếu lấy số endpoint làm thước đo thì sẽ ra kết luận sai (*"CloneBase hơn Base gấp nhiều lần"*).
   Sức mạnh thật của Base nằm trong **trình dựng khuôn trên giao diện quản trị**, không hở qua API.
2. **Mâu thuẫn với cách hiểu cũ về trục "khuôn vs chạy trên khuôn":**  
   Ở [DOI-CHIEU-LARK-CON-LAI.md](DOI-CHIEU-LARK-CON-LAI.md) và [BANG-DOI-CHIEU-CUOI.md](BANG-DOI-CHIEU-CUOI.md) §1.2
   (đã sửa ngày 30/12), Lark vẫn mở **3 chỗ dựng khuôn qua API** (`task/v2/custom_fields`,
   `vc/v1/reserve_configs/:id/form`, `hire/v1/eco_*_custom_fields`, chưa kể `bitable/v1`).  
   Còn ở **Base**, đo đủ 11 phân hệ công khai được **0 / 115 endpoint** tạo trường tùy chỉnh, tạo
   quy trình/giai đoạn, tạo biểu mẫu, tạo công thức, hay tạo hành động tùy chỉnh. **API công khai
   của Base còn ĐÓNG hơn cả Lark ở khâu dựng khuôn.**

---

## 1. Các chỗ mâu thuẫn với tài liệu cũ trong kho — nói thẳng kèm bằng chứng

| # | Tài liệu cũ ghi | Thực tế đo từ Postman JSON / tài liệu kiểm chứng |
|---|---|---|
| 1 | [DOI-CHIEU-API-WORKFLOW.md](DOI-CHIEU-API-WORKFLOW.md):7 ghi *"Toàn bộ bề mặt API Workflow của Base: **12 endpoint**"* | Collection `1345096/SWE84Hd1` trả về đúng **14 endpoint** (chính bảng trong `DOI-CHIEU-API-WORKFLOW.md` dòng 14–26 cũng liệt kê đủ 14 dòng, nhưng tiêu đề đếm nhầm 12). |
| 2 | [DOI-CHIEU-API-REQUEST.md](DOI-CHIEU-API-REQUEST.md):5 và [00-CHI-MUC-DOI-CHIEU.md](00-CHI-MUC-DOI-CHIEU.md):89 ghi ***"9 endpoint"*** | Collection `1345096/SzzheyWQ` trả về đúng **10 endpoint** (chính bảng trong `DOI-CHIEU-API-REQUEST.md` dòng 9–15 cũng liệt kê đủ 10 dòng, nhưng tiêu đề đếm nhầm 9). |
| 3 | Cả `DOI-CHIEU-API-WORKFLOW.md`:30–39 và `DOI-CHIEU-API-REQUEST.md`:35–43 vẫn viết *"CloneBase không có tầng bài đăng + bình luận ở bất cứ phân hệ nào"* | **Đã sai** từ lâu — xem [DOI-CHIEU-INSIDE.md](DOI-CHIEU-INSIDE.md):7–27: CloneBase có bảng đa hình `comments` (`0003_comments.sql`) + `core_comments.rs` phủ **31 loại thực thể**, gồm cả `workflow_job` và `request` (xong cả giao diện 26 màn theo `00-CHI-MUC-DOI-CHIEU.md`:54). Chỉ thiếu tầng *"bài đăng cha bọc bình luận"* (`post/load` → `comment/load`) nếu muốn 2 tầng. |
| 4 | [DOI-CHIEU-ASSET.md](DOI-CHIEU-ASSET.md):115 nói 2 endpoint (`transactions.by.code`, `vendors`) *"chỉ thấy tên, không mở được thân"* | Đọc trực tiếp JSON `26402107/2s9YsGiYxE` xác nhận đầy đủ cả **17/17 endpoint** kèm đường dẫn và tham số (`transactions.by.code` nhận `access_token, username, code, object_type`; `vendors` nhận `access_token`). |

---

## 2. Chi tiết từng phân hệ (3 câu hỏi bắt buộc)

> **Quy tắc 4:** Mục *"Phân hệ của ta thiếu gì"* chỉ ghi những gì **chứng minh được** từ API công
> khai hoặc tài liệu hướng dẫn chính thức trong kho; những phần không suy ra được từ API đều ghi rõ
> *"không có trong tài liệu đã đo"*.

### 2.1 Base Table ↔ CloneBase `tables`

1. **Số endpoint & nhóm (`1345096/2sB3QCSYsG`):** **3 endpoint** (`Record`: 3, tất cả `POST /extapi/v1/*`):
   - `record/create` (`table_id, username, _name, f1, f3, f6, f7`)
   - `record/edit` (`id, username, _name, f3, f5, f7`)
   - `table/records` (`page_id, limit, table_id, created_by, created_from/to, updated_from/to`)
2. **Dựng khuôn vs chạy trên khuôn:** **0 dựng khuôn / 3 chạy dữ liệu.** Không có API tạo bảng, tạo
   cột, sửa cột hay thậm chí đọc danh sách cột — `f1`, `f3`, `f6` là mã cột khách phải tự dò.
3. **CloneBase `tables` thiếu gì (chứng minh được):** Trên bề mặt API công khai đã đo của Base Table,
   **không có mục nào** mà `tables` thiếu (xem [DOI-CHIEU-API-TABLE.md](DOI-CHIEU-API-TABLE.md): `tables`
   có 7 bảng, 26 tuyến, 14 loại cột gồm `lookup`/`rollup`, view, biểu mẫu công khai, thùng rác,
   nhập/xuất). Riêng **lọc bản ghi theo giá trị ô** không có trong `table/records` của Base lẫn
   chưa kiểm tra lại ở `tbl_views` tại phiên này. Những năng lực giao diện khác không có trong tài
   liệu API 3 endpoint: *không có trong tài liệu đã đo*.

### 2.2 Base Workflow ↔ CloneBase `workflow`

1. **Số endpoint & nhóm (`1345096/SWE84Hd1`):** **14 endpoint** (tất cả `POST /extapi/v1/*` —
   **đính chính con số 12 cũ**):
   - `Job` (7): `job/get`, `job/custom.table`, `job/create`, `job/edit`, `job/next`, `job/back`, `job/fail`
   - `Job / Post` (1): `job/post/load` · `Job / Comment` (1): `job/comment/load`
   - `Jobs` (1): `jobs/get`
   - `Workflow` (3): `workflow/get`, `workflow/jobs`, `workflow/stages`
   - `Workflows` (1): `workflows/get`
2. **Dựng khuôn vs chạy trên khuôn:** **0 dựng khuôn / 14 chạy & đọc.** Không có endpoint tạo quy
   trình, tạo giai đoạn, tạo trường tùy chỉnh hay danh mục lý do thất bại — chỉ truyền giá trị qua
   `custom_{key}` (ví dụ `custom_so_hop_dong`, `custom_gia_tri_hop_dong`, `custom_ngay_ky-date/-time`).
3. **CloneBase `workflow` thiếu gì (chứng minh được từ API + `DOI-CHIEU-API-WORKFLOW.md`):**
   - **Bài đăng cha bọc bình luận 2 tầng** (`job/post/load` → `job/comment/load` theo `hid`); CloneBase
     có bình luận 1 tầng qua `core_comments` (`entity='workflow_job'`).
   - **Lý do thất bại dạng danh mục** (`failed_reason_id` ở `job/fail`); CloneBase nhận chuỗi tự do
     (không thống kê nhóm được).
   - **Hạn đặt chi tiết tới giờ:phút khi chuyển bước** (`deadline-date` + `deadline-time` ở `job/next`).
   - *(Đính chính thêm: `overdue` KHÔNG thiếu — đã kiểm là lọc `status='active' AND step_due_at < ?`.)*

### 2.3 Base Request ↔ CloneBase `requests`

1. **Số endpoint & nhóm (`1345096/SzzheyWQ`):** **10 endpoint** (tất cả `POST /extapi/v1/*` —
   **đính chính con số 9 cũ**):
   - `Group` (2): `group/get`, `group/list`
   - `Request` (5): `request/get`, `request/list`, `request/create`, `request/custom.table`, `request/add.follower`
   - `Request / Direct` (1): `request/direct/create`
   - `Request / Post` (1): `request/post/load` · `Request / Comment` (1): `request/comment/load`
2. **Dựng khuôn vs chạy trên khuôn:** **0 dựng khuôn / 10 chạy & đọc.** Nhóm đề xuất (`group`) và
   trường tùy chỉnh (`custom_*`) đều dựng ở hậu đài; API chỉ tạo/đọc phiếu.
3. **CloneBase `requests` thiếu gì (chứng minh được từ API + `DOI-CHIEU-API-REQUEST.md`):**
   - **Đề xuất "direct"** (`request/direct/create` — tự nhập `approvers`, không cần cấu hình trước
     loại đề xuất). Ở CloneBase, mọi đề xuất bắt buộc có `type_id`.
   - **Bài đăng cha 2 tầng** (`request/post/load` → `request/comment/load`); bình luận 1 tầng **đã có**
     qua `core_comments` (`entity='request'`).
   - *(Không thiếu `direct_managers`: `requests` đã có 8 loại người duyệt.)*

### 2.4 Base Wework ↔ CloneBase `tasks`

1. **Số endpoint & nhóm (`1345096/SztA68Az`):** **33 endpoint** (tất cả `POST /extapi/v3/*`):
   - `Project` (12): `create`, `edit`, `list`, `get`, `get.full`, `manager/{add,set,exchange}`, `member/{add,set,exchange}`, `user/remove.list`
   - `Task` (8): `create`, `edit`, `get`, `status/mark.done`, `comments`, `logs`, `custom.table`, `project`
   - `Department` (7): `create`, `edit`, `remove`, `get`, `list`, `manager/{add,remove}`
   - `Tasklist` (2): `get`, `create` · `Topic` (2): `list`, `get` · `User` (2): `tasks`, `activities`
2. **Dựng khuôn vs chạy trên khuôn:** **0 tạo trường/công thức/mẫu quy tắc.** Có 3 endpoint tạo vật
   chứa (`project/create`, `dept/create`, `tasklist/create`); 30 endpoint còn lại quản lý thành viên,
   đọc và ghi công việc trên trường `custom_*` đã cấu hình sẵn.
3. **CloneBase `tasks` thiếu gì (chứng minh được từ API + `DOI-CHIEU-WEWORK.md` §4):**
   - **Phạm vi API xác nhận rõ:** `metatype=project|team` (tách Dự án vs Phòng ban với bộ view khác
     nhau), `external=0|1` (dự án có khách ngoài), `task/custom.table` (**trường tùy chỉnh dạng bảng**),
     `topic/list` + `topic/get` (**chủ đề thảo luận** cấp dự án có phân trang/sắp xếp), thực thể
     `dept` riêng của phân hệ việc, và API **chuyển/bàn giao thành viên giữa 2 dự án** (`exchange.single`/`exchange.list`).
   - **Tài liệu hướng dẫn (93 bài) xác nhận thêm** (xem `DOI-CHIEU-WEWORK.md` §4): trường công thức
     và trường riêng cho kết quả, lặp theo ngày / ngày cuối tháng / thứ lần thứ N, lag theo giờ và
     kéo sớm lại, nhập phụ thuộc bằng Excel, trạng thái *Thất bại* có danh mục lý do, người đánh giá +
     SLA theo nhóm việc, công tắc ẩn việc thành viên mặc định, ủy quyền giao việc, mốc có % tiến độ.
   - *(Đính chính cũ vẫn giữ: bình luận 1 tầng, phụ thuộc 4 quan hệ `FS/SS/FF/SF` + phát hiện vòng,
     nhập trường tùy chỉnh chung 1 sheet Excel, và việc con tới 50 cấp đều ĐÃ CÓ.)*

### 2.5 Base Goal ↔ CloneBase `goals`

1. **Số endpoint & nhóm (`11329832/TzecE5zg`):** **23 endpoint** (tất cả `POST /extapi/v1/*`):
   - `Cycle` (7): `get`, `get.full`, `list`, `create`, `checkins`, `krs`, `reviews`
   - `Target` (8): `get`, `get.full`, `create/{okr,kpi}.{company,dept,team}`
   - `Goal` (4): `get`, `get.full`, `create.{okr,kpi}`
   - `Key result` (2): `get`, `create`
   - `Checkin` (2): `checkin/goal.kpi`, `checkin/kr`
2. **Dựng khuôn vs chạy trên khuôn:** **0 tạo metric, công thức, hay trường tùy chỉnh.** Toàn bộ 23
   endpoint chỉ `get` và `create` — **0 endpoint sửa hoặc xóa**.
3. **CloneBase `goals` thiếu gì (chứng minh được từ API + `DOI-CHIEU-GOAL.md` §4):**
   - **API xác nhận rõ:** phân tách **OKR vs KPI (`metatype`)**, thư viện **chỉ số `metric_code`**
     (đơn vị, hướng, công thức), thực thể **`team_code`**, cờ **`committed`** (cam kết/kỳ vọng),
     trạng thái **`draft`**, **`confidence` 4 mức** (`low|average|high|sure`), **`workload`** (ước
     lượng công), tiêu đề bắt buộc khi check-in, định danh bằng mã (`cycle_path`, `dept_code`,
     `team_code`, `metric_code`), và `owners` theo từng chu kỳ.
   - **Tài liệu hướng dẫn (24 bài) xác nhận thêm:** trường tùy chỉnh theo chu kỳ (8 loại) và form
     đánh giá (5 loại), check-in tự động qua webhook từng metric, liên kết chéo song song với liên kết
     trong chu kỳ, đánh giá quản lý có cấu trúc.

### 2.6 Base Drive ↔ CloneBase `drive`

1. **Số endpoint & nhóm:** **0 endpoint công khai** — không có collection Postman độc lập trong mục
   lục `help.base.vn/.../63000258324-base-public-api`.
2. **Dựng khuôn vs chạy trên khuôn:** Không áp dụng (không hở API).
3. **CloneBase `drive` thiếu gì:** Theo [DOI-CHIEU-DRIVE-ONBOARD.md](DOI-CHIEU-DRIVE-ONBOARD.md)
   Phần I (đối chiếu 6 bài hướng dẫn Base Drive): **không có mục thiếu đáng kể** — 6 bài của Base
   đều có đối ứng; CloneBase còn có thêm 3 không gian, tài liệu nội bộ có phiên bản, hạn mức, và nối
   trình ký. *Khả năng tích hợp API ngoài của Base Drive: không có trong tài liệu đã đo.*

### 2.7 Base Meeting ↔ CloneBase `meetings`

1. **Số endpoint & nhóm (`1345096/2sA3kbfy2n`):** **3 endpoint** (tất cả `POST /extapi/v1/*`, **100% chỉ đọc**):
   - `group/list`, `meeting/list`, `repeated.meeting/list`
2. **Dựng khuôn vs chạy trên khuôn:** **0 dựng khuôn / 3 chỉ đọc.**
3. **CloneBase `meetings` thiếu gì (chứng minh được từ API + `DOI-CHIEU-BOOKING-MEETING.md` §5.2):**
   - **API xác nhận rõ:** **`group/list`** — nhóm cuộc họp do khách tự tạo (ở CloneBase `KINDS` đang
     cố định 7 loại).
   - **Tài liệu hướng dẫn (16 bài) xác nhận thêm:** mẫu in gắn theo nhóm khách tự tạo, nhập khách từ
     Excel trực tiếp ở backend, gửi thư mời khách & nhắc lịch họp (hiện còn phụ thuộc tiến trình Node).

### 2.8 Base Booking ↔ CloneBase `booking`

1. **Số endpoint & nhóm (`14010308/2s93K1oKD6`):** **4 endpoint** (`/extapi/v1/*`, **100% chỉ đọc**):
   - `POST booking/list` *(dùng `access_token_v2`)*
   - `GET group/list`, `GET resource/list`, `GET purpose/list`
2. **Dựng khuôn vs chạy trên khuôn:** **0 dựng khuôn / 4 chỉ đọc.**
3. **CloneBase `booking` thiếu gì (chứng minh được từ API + `DOI-CHIEU-BOOKING-MEETING.md` §5.1):**
   - **API xác nhận rõ:** **`purpose/list`** — *mục đích sử dụng* là thực thể riêng (và trường tùy
     chỉnh gắn theo từng mục đích); **`group/list`** — loại/nhóm tài nguyên mở.
   - **Tài liệu hướng dẫn (21 bài) xác nhận thêm:** 3 kiểu duyệt (một người / song song / lần lượt),
     người theo dõi được duyệt thay, ACL xem/đăng ký theo phòng ban cho từng tài nguyên, đơn lặp lại
     là thực thể riêng (kể cả lặp theo tháng), nhân bản đơn, cài đặt email theo tài nguyên, báo cáo
     theo mục đích, trường tùy chỉnh dạng bảng/chọn nhiều.

### 2.9 Base Asset ↔ CloneBase `assets`

1. **Số endpoint & nhóm (`26402107/2s9YsGiYxE`, thư mục `5. Base Asset`):** **17 endpoint**
   *(lưu ý: collection này dùng chung với Finance 8, Income 26, Expense 21, BankFeeds 3 — đã lọc riêng
   đúng 17 mục của Asset, không chạm 58 mục tài chính)*:
   - **Ghi qua webhook (3):** `/webhook/asset/create/{location_token}`,
     `/webhook/asset/dispose/{location_token}`, `/webhook/asset/custom.action/{custom_action_token}`
   - **Đọc qua `extapi/v1/asset/*` (14):** `assets`, `stocks`, `requests`, `work.orders`, `audits`,
     `transactions.by.code`, `transactions.by.id`, `locations`, `vendors`, `types`, `tags`,
     `statuses`, `custom.actions`, `request.purposes`
2. **Dựng khuôn vs chạy trên khuôn:** **0 tạo/sửa khuôn / 14 đọc danh mục + dữ liệu + 3 ghi sự kiện.**
   Hành động tùy chỉnh, trạng thái, loại tài sản, mục đích đề xuất đều dựng ở hậu đài; API chỉ liệt kê
   và kích hoạt qua token.
3. **CloneBase `assets` thiếu gì (chứng minh được từ API + `DOI-CHIEU-ASSET.md` §3.1):**
   - **API xác nhận rõ:**
     - `statuses`: trạng thái do khách tự tạo (CloneBase đang đóng cứng 7 trạng thái);
     - `custom.actions`: hành động/nghiệp vụ do khách tự tạo (CloneBase đóng cứng 6 loại biến động);
     - `stocks`: linh kiện/tồn kho quản theo số lượng (*trong kho / đang dùng / mức tối thiểu*);
     - `vendors`: danh mục nhà cung cấp (CloneBase đang là text tự do);
     - `tags`: nhãn tài sản;
     - `requests` + `request.purposes`: đề xuất mua/sửa/thay có luồng duyệt;
     - `work.orders`: lệnh bảo dưỡng/công việc lặp định kỳ.
   - **Tài liệu hướng dẫn (39 bài) xác nhận thêm:** trường tùy chỉnh riêng từng loại tài sản (hiện
     dùng chung toàn bộ), mẫu in `.docx` tự nạp, người theo dõi địa điểm, xuất Excel danh sách, tự
     kiểm kê bởi người giữ, nhân bản tài sản, hạn hiệu lực đợt kiểm kê. *(3 điểm khấu hao khác là do
     chế độ tài sản công VN khác doanh nghiệp, không tính là thiếu.)*

### 2.10 Base Inside ↔ CloneBase `news`

1. **Số endpoint & nhóm (`14010308/2s93CKPZyM`):** **8 endpoint** (`/extapi/v2/*`):
   - **Ghi (2, `POST`):** `companynews/create`, `article/create`
   - **Đọc (6, `GET`):** `articles/get`, `companynews/get`, `events/get`, `polls/get`, `topics/get`,
     `channels/get`
2. **Dựng khuôn vs chạy trên khuôn:** **0 dựng khuôn / 8 tạo nội dung & đọc.** Không có API tạo kênh,
   phân quyền kênh, tạo sự kiện hay tạo bình chọn.
3. **CloneBase `news` thiếu gì (chứng minh được từ API + `DOI-CHIEU-INSIDE.md` §2.3):**
   - Trên bề mặt API công khai: `companynews`, `article`, `events`, `polls`, `topics`, `channels` đều
     đã có đối ứng trong `news` (`news_posts`, `news_events`, `news_polls`, `news_channels`, `news_qa_topics`).
   - **Tài liệu hướng dẫn (42 bài) ghi 5 mục thiếu hẹp:** liên kết Base Reward (không có phân hệ),
     quyền đăng tách khỏi quyền thành viên kênh, cờ đóng/mở kênh (`deleted_at` ≠ đóng), bài tự sinh
     chào đón thành viên mới, loại bài cập nhật nhanh. *(Lưu ý: `news` cũng có thêm `news_kb_*` +
     `news_kb_acks` bắt xác nhận đã đọc.)*

### 2.11 Base Knowledge ↔ CloneBase `news` (`news_kb_*` + `news_library`)

1. **Số endpoint & nhóm:** **0 endpoint công khai** — không có collection Postman độc lập trong mục
   lục `help.base.vn/.../63000258324-base-public-api`.
2. **Dựng khuôn vs chạy trên khuôn:** Không áp dụng (không hở API).
3. **CloneBase `news` (`news_kb_*`) thiếu gì:** Theo
   [DOI-CHIEU-TEST-KNOWLEDGE-CASE.md](DOI-CHIEU-TEST-KNOWLEDGE-CASE.md) §2 (đối chiếu 7 bài hướng
   dẫn Base Knowledge): **chỉ 1 mục thiếu thật là cổng duyệt bài tri thức** (`news_kb_articles.status`
   hiện mặc định `'published'`). Cây phân cấp, phiên bản, chỉ mục toàn văn và xác nhận đã đọc đều đã
   có. *Khả năng tích hợp API ngoài của Base Knowledge: không có trong tài liệu đã đo.*

---

## 3. So sánh nhanh trục "mở khuôn qua API": Base vs Lark

| Tiêu chí | **Base (11 phân hệ vừa đo)** | **Lark (8 nhóm vừa đo + 3 nhóm cũ)** |
|---|---|---|
| Tổng endpoint trong phạm vi đo | **115** (9/11 phân hệ có Postman) | **608** (8 nhóm mới) + 339 (`corehr`/`apaas`/`performance`) |
| Endpoint tạo/sửa **trường tùy chỉnh** qua API | **0** | **Có** (`task/v2/custom_fields`, `vc/v1/reserve_configs/:id/form`, `hire/v1/eco_*_custom_fields`, cộng `bitable/v1`) |
| Endpoint tạo/sửa **mẫu quy trình / biểu mẫu lõi** | **0** | **Đóng** đối với lõi (`corehr`, `performance`, `apaas`, 11 endpoint schema nội bộ của `hire`) |
| Hợp đồng dữ liệu trả về trong tài liệu API | Nhiều bộ ghi *"No response body"* (Goal, Booking, Meeting, Wework) | Khai báo TypeScript đầy đủ kiểu & enum trong `larksuite/node-sdk` |
| Phân hệ không hở API công khai trong phạm vi đo | `Base Drive`, `Base Knowledge` (0 collection) | *(cả 8 nhóm mới đều có SDK đầy đủ)* |

**Kết luận cho hướng đi CloneBase:** Các con số đo trực tiếp từ Postman xác nhận lại hướng **T1 → T2 → T3**
trong [BANG-DOI-CHIEU-CUOI.md](BANG-DOI-CHIEU-CUOI.md): **đừng đo mức "xong việc" bằng số endpoint
hay số tính năng lẻ của Base.** Thứ đáng giữ là nền đa cơ quan + kiểm quyền 2 lớp (T1) và nhân rộng
khuôn `default_config()` + `deep_merge` (T2) — đặc biệt ở những chỗ API của Base lộ rõ thực thể mở
như `purpose` (`Booking`), `group` (`Meeting`), `statuses`/`custom.actions` (`Asset`), và `direct`
(`Request`).

---

## 4. Cách tái lập số liệu

```powershell
$dir = "<thu-muc-tam>"
$colls = @{
  table="1345096/2sB3QCSYsG"; workflow="1345096/SWE84Hd1"; request="1345096/SzzheyWQ";
  wework="1345096/SztA68Az"; goal="11329832/TzecE5zg"; meeting="1345096/2sA3kbfy2n";
  booking="14010308/2s93K1oKD6"; asset_fin="26402107/2s9YsGiYxE"; inside="14010308/2s93CKPZyM"
}
foreach ($k in $colls.Keys) {
  $url = "https://documenter.gw.postman.com/api/collections/$($colls[$k])?segregateAuth=true&versionTag=latest"
  Invoke-WebRequest -Uri $url -OutFile "$dir\$k.json" -UseBasicParsing
}
# Duyet de quy item[] trong tung JSON (rieng asset_fin chi lay thu muc "5. Base Asset").
# Ket qua ngay 30/12/2026:
#   table=3, workflow=14, request=10, wework=33, goal=23, drive=0,
#   meeting=3, booking=4, asset=17, inside=8, knowledge=0  (Tong = 115)
```

---

## 5. Giới hạn đo

- **Không đăng nhập, không chạm tenant thật của Ban QLDA.** Mọi kết luận về Base chỉ phản ánh đúng
  tài liệu Postman công khai tải ngày 30/12/2026 và các tài liệu hướng dẫn đã tổng hợp sẵn trong kho.
- **Không đọc mã nguồn CloneBase** (`crates/`, `server/`) để giữ cứng ranh giới lane Thiết kế; mọi
  nhận định phía CloneBase dẫn nguồn từ các tệp `DOI-CHIEU-*.md` đã có trong
  `platform-rust/docs/giao-dien/`.
- **Không chạm** `citizen`, `gpmb`, `hrm`, `payroll`, `recruit` (cả tài liệu lẫn mã).
