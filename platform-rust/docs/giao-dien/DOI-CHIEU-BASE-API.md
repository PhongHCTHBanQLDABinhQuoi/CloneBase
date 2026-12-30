# Đo API công khai của Base (27 phân hệ) ↔ CloneBase

> Đo ngày **30/12/2026** (đợt 1: 11 phân hệ; đợt 2: bổ sung 16 phân hệ còn lại). Thực hiện đúng
> phương pháp đã dùng với Lark ở [DOI-CHIEU-LARK-CON-LAI.md](DOI-CHIEU-LARK-CON-LAI.md).  
> **Nguồn đo duy nhất về Base:** các bộ **Postman Public API chính thức** liệt kê tại
> `help.base.vn/.../63000258324-base-public-api` (tải trực tiếp JSON qua
> `https://documenter.gw.postman.com/api/collections/<id>?segregateAuth=true&versionTag=latest` —
> **không đăng nhập, không chạm hệ thống Base đang chạy thật của Ban QLDA**, và **không chép** bất kỳ
> giá trị token ví dụ nào trong Postman).  
> **Phạm vi:** 27 phân hệ ngoài vùng cấm. **Không** đụng tới dân cư, GPMB, nhân sự, chấm công, tiền
> lương, bảo hiểm, tuyển dụng (cả mã lẫn tài liệu).  
> **Nguồn CloneBase:** đối chiếu bằng các tài liệu kiểm chứng sẵn có trong
> `platform-rust/docs/giao-dien/` (không mở `crates/`, `server/`, `data/`, `.env`).

---

## 0. Bảng tổng hợp — nhìn một lần thấy bức tranh (27 phân hệ)

### Đợt 1 — 11 phân hệ đầu

| # | Phân hệ Base | Đối ứng CloneBase | Endpoint công khai Base | Tạo/sửa **khuôn** qua API | Ghi / Xóa dữ liệu | Nguồn Postman công khai | Ghi chú nhanh / đính chính |
|---|---|---|---:|---:|---|---|---|
| 1 | **Base Table** | `tables` | **3** | **0** | Ghi 2 / Xóa 0 | `1345096/2sB3QCSYsG` | Không có liệt kê bảng hay đọc cột; tài liệu chỉ cách mở F12 lấy ID |
| 2 | **Base Workflow** | `workflow` | **14** | **0** | Ghi 5 / Xóa 0 | `1345096/SWE84Hd1` | **Đính chính:** tài liệu cũ ghi *12*, thực tế là **14** |
| 3 | **Base Request** | `requests` | **10** | **0** | Ghi 3 / Xóa 0 | `1345096/SzzheyWQ` | **Đính chính:** tài liệu cũ ghi *9*, thực tế là **10** |
| 4 | **Base Wework** | `tasks` | **33** | **0** *(3 tạo vật chứa)* | Ghi 17 *(gồm 2 gỡ TV)* / Đọc 15 / Xóa 1 (`dept/remove`) | `1345096/SztA68Az` | Không tạo trường tùy chỉnh, không xóa việc/dự án, không tạo việc con |
| 5 | **Base Goal** | `goals` | **23** | **0** *(tạo kỳ/mục tiêu/KR)* | Ghi 12 / Đọc 11 / Xóa 0 | `11329832/TzecE5zg` | **0 endpoint sửa/xóa**; không hở metric hay công thức |
| 6 | **Base Drive** | `drive` | **0** | **0** | — | *(không có collection)* | Không có bộ API công khai độc lập trong mục lục Base |
| 7 | **Base Meeting** | `meetings` | **3** | **0** | Ghi 0 / Xóa 0 | `1345096/2sA3kbfy2n` | 100% chỉ đọc |
| 8 | **Base Booking** | `booking` | **4** | **0** | Ghi 0 / Xóa 0 | `14010308/2s93K1oKD6` | 100% chỉ đọc; cả 4 endpoint dùng `access_token_v2` *(3 `GET` truyền qua query)* |
| 9 | **Base Asset** | `assets` | **17** | **0** | Ghi 3 (webhook) / Xóa 0 | `26402107/2s9YsGiYxE` *(mục 5)* | Đọc 14 `extapi/v1` + ghi 3 `/webhook/asset/*` |
| 10 | **Base Inside** | `news` (+ `chat` ngoài API) | **8** | **0** | Ghi 2 / Xóa 0 | `14010308/2s93CKPZyM` | `extapi/v2`; 2 `POST` tạo tin/bài + 6 `GET` đọc |
| 11 | **Base Knowledge** | `news` (`news_kb_*` + `news_library`) | **0** | **0** | — | *(không có collection)* | Không có bộ API công khai độc lập trong mục lục Base |
| | **Tiểu tổng đợt 1 (11 phân hệ)** | | **115** | **0 / 115 (0%)** | | **9/11 có Postman** | |

### Đợt 2 — 16 phân hệ còn lại

| # | Phân hệ Base | Đối ứng CloneBase | Endpoint công khai Base | Tạo/sửa **khuôn** qua API | Ghi / Xóa dữ liệu | Nguồn Postman công khai | Ghi chú nhanh / đính chính |
|---|---|---|---:|---:|---|---|---|
| 12 | **Base Expense** | *(không có đối ứng 1-1; mượn `req_*`)* | **21** | **0** | Ghi 11 (webhook) / Xóa 0 | `26402107/2s9YsGiYxE` *(mục 3)* | 4 báo cáo + 7 chi phí + 7 khoản tiền ra + 3 hóa đơn |
| 13 | **Base Finance** | *(không có đối ứng)* | **8** | **0** *(1 thêm nút chiều)* | Ghi 4 / Xóa 0 | `26402107/2s9YsGiYxE` *(mục 1)* | `dimension/node/create` chỉ thêm nút vào chiều đã dựng |
| 14 | **Base BankFeeds** | *(không có đối ứng)* | **3** | **0** | Ghi 2 / Xóa 0 | `26402107/2s9YsGiYxE` *(mục 4)* | Đẩy tin SMS/app ngân hàng vào & đọc giao dịch |
| 15 | **Base Square** | `news` (`news_qa_topics`, một phần) | **4** | **0** | Ghi 0 / Xóa 0 | `1345096/2sAXqs83S8` | 100% chỉ đọc (`question`, `stack`, `topic`) |
| 16 | **Base Sign** | `esign` | **1** | **0** | Ghi 0 / Xóa 0 | `10632027/TzsWsUrj` | **Đính chính:** `DOI-CHIEU-CHAT-KYSO.md` ghi *không có API*! |
| 17 | **Base Office** | `docs` *(lệch nghĩa một phần)* | **2** | **0** | Ghi 1 (webhook) / Xóa 0 | `14010308/UUy4d5eu` | Tạo văn bản qua `{doctype_webhook_url}` + `GET /extapi/v1/docs/get` |
| 18 | **Base Service** | `requests` + `workflow` *(rải)* | **22** *(28 mục thô)* | **0** | Ghi 13 / Xóa 1 (`delete.bulk`) | `24787730/2sB2cYcfdo` | **Đính chính:** tài liệu cũ ghi *11*, JSON thực có **22 endpoint** (`extapi`/`webhook`), 5 nháp rỗng + 1 `/ajax/` nội bộ |
| 19 | **Base Message** | `chat` | **0** | **0** | — | *(không có collection)* | Xác nhận đúng như `DOI-CHIEU-CHAT-KYSO.md` |
| 20 | **Base Reward** | *(không có đối ứng)* | **0** | **0** | — | *(không có collection)* | Không có API công khai trong mục lục Base |
| 21 | **Base Referral** | *(không có đối ứng)* | **0** | **0** | — | *(không có collection)* | Không có API công khai trong mục lục Base |
| 22 | **Base Test** | `training` (`tr_quizzes`, gắn khóa học) | **0** | **0** | — | *(không có collection)* | Không có API công khai trong mục lục Base |
| 23 | **Base Review** | `kpi` *(khác mô hình)* | **0** | **0** | — | *(không có collection)* | Không có API công khai trong mục lục Base |
| 24 | **Base Process** | `automation` | **0** | **0** | — | *(không có collection)* | Lớp không-mã gọi chính API công khai của app khác |
| 25 | **Base Case** | `assets` (`ast_audits`, một phần) | **0** | **0** | — | *(không có collection)* | Không có API công khai trong mục lục Base |
| 26 | **Base Run** | *(không có đối ứng)* | **0** | **0** | — | *(không có collection)* | Không có API công khai trong mục lục Base |
| 27 | **Base Xspace** | `portal` *(một phần)* | **0** | **0** | — | *(không có collection)* | Không có API công khai trong mục lục Base |
| | **Tiểu tổng đợt 2 (16 phân hệ)** | | **61** *(67 mục thô)* | **0 / 61 (0%)** | | **7/16 có Postman** | |
| | **TỔNG (27 phân hệ)** | | **176** *(182 mục thô)* | **0 / 176 (0%)** | | **16/27 có Postman** | **0 endpoint tạo trường, công thức, biểu mẫu, hay bước quy trình** |

### Hai câu trả lời thẳng cho HCTH trước khi vào chi tiết

1. **Vì sao không thể trả lời *"còn bao nhiêu % so với Base"* bằng số endpoint API?**  
   Vì bề mặt API công khai của Base **rất mỏng**: 27 phân hệ cộng lại chỉ có **176 endpoint thực**
   (**182 mục thô**, trong đó **11/27 phân hệ = 0**, `Table` = **3**, `Meeting` = **3**, `Booking` = **4**,
   `Sign` = **1**, `Office` = **2**, `Square` = **4**).
   Nếu lấy số endpoint làm thước đo thì sẽ ra kết luận sai (*"CloneBase hơn Base gấp nhiều lần"*).
   Sức mạnh thật của Base nằm trong **trình dựng khuôn trên giao diện quản trị**, không hở qua API.
2. **Mâu thuẫn với cách hiểu cũ về trục "khuôn vs chạy trên khuôn":**  
   Ở [DOI-CHIEU-LARK-CON-LAI.md](DOI-CHIEU-LARK-CON-LAI.md) và [BANG-DOI-CHIEU-CUOI.md](BANG-DOI-CHIEU-CUOI.md) §1.2
   (đã sửa ngày 30/12), sau khi đo đủ **19 nhóm (980 endpoint)**, Lark mở **6 chỗ dựng khuôn/lược đồ
   qua API** — mạnh nhất là **`bitable`+`base` (24/52 = 46,2%, KHÔNG phải phần rẻ)**, cùng
   `task/v2/custom_fields`, `vc/v1/reserve_configs/:id/form`, `hire/v1/eco_*_custom_fields`,
   `helpdesk/v1/ticket_customized_fields`, `search/v2/schemas` (cộng `approval` tạo mẫu).  
   Còn ở **Base**, đo đủ 27 phân hệ công khai được **0 / 176 endpoint** tạo trường tùy chỉnh, tạo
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
| 5 | [DOI-CHIEU-CHAT-KYSO.md](DOI-CHIEU-CHAT-KYSO.md):15 & [00-CHI-MUC-DOI-CHIEU.md](00-CHI-MUC-DOI-CHIEU.md):76 ghi *"Base KHÔNG công bố API công khai cho Message lẫn Sign"* | **Base Sign CÓ API công khai**: `documenter.getpostman.com/view/10632027/TzsWsUrj` (`POST /extapiv2/document/get`, nhận `access_token`, `start_date`, `end_date`). Riêng `Message` đúng là không có. |
| 6 | [DOI-CHIEU-SERVICE-PROCESS.md](DOI-CHIEU-SERVICE-PROCESS.md):34 & [00-CHI-MUC-DOI-CHIEU.md](00-CHI-MUC-DOI-CHIEU.md):79 ghi Base Service có ***"11 endpoint"*** (9 ghi, 2 đọc) | Collection `24787730/2sB2cYcfdo` có **28 mục thô**, lọc sạch 5 mục nháp rỗng `"New Request"` và 1 đường nội bộ `/ajax/api/esign/request` còn **22 endpoint công khai thực** (gồm nhóm `Finance` 4 endpoint ngân sách, `ticket/get.all`, `ticket/get.detail`, `ticket/get.activity.logs`, `service/get.all`, `compound/get.all`, `group/get.all`, và webhook khởi động `/webhook/service/start/...`). |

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
   nhập/xuất). Riêng **lọc bản ghi theo giá trị ô**: không có trong `table/records` của Base, còn ở
   CloneBase đã được [test-row-col.js](../../../tests/contract/tables-quyen/test-row-col.js) xác nhận
   `?filters=` (kể cả `match=any`) và `?q=` hoạt động kèm kiểm quyền dòng/cột. Những năng lực giao
   diện khác không có trong tài liệu API 3 endpoint: *không có trong tài liệu đã đo*.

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
   - `POST booking/list`, `GET group/list`, `GET resource/list`, `GET purpose/list` *(3 endpoint `GET` truyền `access_token_v2` trực tiếp trên query string; `POST booking/list` theo chuẩn token v2)*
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

## 2B. Chi tiết đợt 2 — 16 phân hệ Base còn lại

### 2.12 Base Expense (21 endpoint — `26402107/2s9YsGiYxE`, thư mục `3. Base Expense`)
1. **Số endpoint & nhóm:** `Expense Reports` (**4**: `report/detail`, `report/get`, 2 webhook tạo/sửa `propose_value`) · `Expenses` (**7**: `expenses/detail`, `expenses/get`, `expenses/by.time`, 3 webhook tạo/tạm ứng/duyệt + 1 webhook `reject`) · `Outflows` (**7**: `outflows/detail`, `outflows/get`, `outflows/by.time`, 4 webhook ghi nhận chi/thanh toán/tạm ứng/chuyển khoản) · `Invoices` (**3**: `invoices/detail`, `invoices/get`, `invoices/by.time`). *(Một số mục dùng chung `/webhook/expense/create/{token}` và `/webhook/outflow/create/{token}`, phân biệt bằng tham số/hành động.)*
2. **Dựng khuôn vs chạy trên khuôn:** **0 dựng khuôn / 21 chạy dữ liệu.** Không có endpoint tạo loại bộ hồ sơ, loại chi phí, trường tùy chỉnh, hay quy tắc duyệt.
3. **CloneBase thiếu gì:** không có phân hệ Expense chuyên biệt (`DOI-CHIEU-EXPENSE.md`). Có xương sống duyệt `req_*` nhưng thiếu **sổ tiền / khoản tiền ra (`outflows`) / hóa đơn gắn nhiều hạng mục (`invoices`)**.

### 2.13 Base Finance (8 endpoint — `26402107/2s9YsGiYxE`, thư mục `1. Base Finance`)
1. **Số endpoint & nhóm:** `Revenue Units` (**2**: `revenueunits/get`, `revenuecenters/get`) · `Budgets` (**3** webhook: `budget/create`, `budget/allocate`, `budget/update.followers`) · `Inflow Codes` (**2**: `inflowcodes/get`, `inflowcodegroups/get`) · `Custom Dimensions` (**1**: `dimension/node/create`).
2. **Dựng khuôn vs chạy trên khuôn:** **0 tạo lược đồ.** `dimension/node/create` chỉ thêm nút giá trị vào một `dimension_code` đã dựng sẵn; không có API tạo chiều mới hay cấu trúc ngân sách.
3. **CloneBase thiếu gì:** **không có phân hệ đối ứng.** Phần kế toán/ngân sách doanh nghiệp nằm ngoài phạm vi 29 phân hệ hiện tại.

### 2.14 Base BankFeeds (3 endpoint — `26402107/2s9YsGiYxE`, thư mục `4. Base BankFeeds`)
1. **Số endpoint & nhóm:** `sms/message`, `mobile/message` (đẩy thông báo biến động số dư), `transaction/get` (đọc giao dịch theo thời gian).
2. **Dựng khuôn vs chạy trên khuôn:** **0 dựng khuôn / 3 nhập & đọc giao dịch.**
3. **CloneBase thiếu gì:** **không có phân hệ đối ứng** (và cơ quan nhà nước không cần tự dựng đồng bộ SMS ngân hàng).

### 2.15 Base Square (4 endpoint — `1345096/2sAXqs83S8`)
1. **Số endpoint & nhóm:** `Question` (**2**: `question/get.answers`, `question/list`) · `Stack` (**1**: `stack/list`) · `Topic` (**1**: `topic/list`). Tất cả là `POST` **chỉ đọc**.
2. **Dựng khuôn vs chạy trên khuôn:** **0 dựng khuôn / 4 chỉ đọc.**
3. **CloneBase thiếu gì:** đối ứng một phần ở `news` (`news_qa_topics`, `news_answer_votes`, `news_points` — xem `DOI-CHIEU-INSIDE.md`:85). Khái niệm *Stack* tách riêng: *chưa có trong tài liệu đã đo của `news`*.

### 2.16 Base Sign (1 endpoint — `10632027/TzsWsUrj`) — **ĐÍNH CHÍNH**
1. **Số endpoint & nhóm:** **1 endpoint** duy nhất: `POST /extapiv2/document/get` (tham số `access_token`, `start_date`, `end_date`).
2. **Dựng khuôn vs chạy trên khuôn:** **0 dựng khuôn / 1 chỉ đọc.**
3. **CloneBase `esign` thiếu gì:** API 1 endpoint chỉ đọc không lộ tính năng nào mà `esign` thiếu. Theo tài liệu hướng dẫn (`00-CHI-MUC-DOI-CHIEU.md`:76), chỗ thiếu thật là **tích hợp chữ ký số CA chuyên dùng công vụ + con dấu**.

### 2.17 Base Office (2 endpoint — `14010308/UUy4d5eu`)
1. **Số endpoint & nhóm:** `POST {doctype_webhook_url}` (tạo văn bản với ~30 tham số gồm `collection_id`, `storage_id`, `scode-prefix`, `metatype`...) và `GET /extapi/v1/docs/get` (đọc văn bản).
2. **Dựng khuôn vs chạy trên khuôn:** **0 dựng khuôn / 2 tạo & đọc.** Không tạo loại văn bản hay trường tùy chỉnh qua API.
3. **CloneBase `docs` thiếu gì (chứng minh từ API + `DOI-CHIEU-SAN-PHAM-OFFICE.md`):** API lộ `storage_id` và `collection_id` khớp với tính năng **theo dõi vị trí lưu trữ bản cứng** (*Văn phòng → Kho → Sổ lưu trữ*) mà `docs` hiện chưa có; **trình ký, SLA, thùng rác, cây thư mục** cũng đã có ở sản phẩm Base Office (không thấy qua API 2 endpoint).

### 2.18 Base Service (22 endpoint thực / 28 mục thô — `24787730/2sB2cYcfdo`) — **ĐÍNH CHÍNH**
1. **Số endpoint & nhóm:** *(`DOI-CHIEU-SERVICE-PROCESS.md` trước ghi 11; JSON đầy đủ có 28 mục — bỏ 5 mục nháp rỗng `"New Request"` và 1 đường nội bộ `/ajax/api/esign/request` còn **22 endpoint công khai thực**)*:
   - **Xử lý & thực thi phiếu (9):** `ticket/create`, `ticket/edit`, `ticket/edit.custom.fields`, `ticket/move.back`, `ticket/execute`, `ticket/assign`, `ticket/move.to.block`, `ticket/add.bulk.followers`, `/webhook/service/start/<key>` *(không chép khóa ví dụ thật!)*.
   - **Lấy thông tin (8):** `service/get.all`, `compound/get.all`, `group/get.all`, `service/get.stages`, `ticket/get.detail`, `ticket/get.all`, `ticket/get.activity.logs`, `ticket/get.possible.actions`.
   - **Nhóm Finance gắn kèm (4 — gọi sang `finance.base.com.vn`):** `budget/create`, `budget/deactivate`, `budget/allocate`, `budget/update.followers` *(3 mục trùng nghĩa với thư mục `1. Base Finance` ở `asset_fin.json`)* .
   - **Xóa hàng loạt (1):** `ticket/delete.bulk`.
2. **Dựng khuôn vs chạy trên khuôn:** **0 dựng khuôn / 22 chạy & đọc.** Không tạo dịch vụ, đồ thị khối, dây nối hay trường tùy chỉnh qua API — chỉ gọi thực thi trên khối đã dựng.
3. **CloneBase thiếu gì (`requests` + `workflow` + `automation`):** CloneBase chưa có **tầng đồ thị khối tổng quát** (nhánh song song, khối hợp nhất, dịch vụ lồng dịch vụ — `compound/get.all`, công thức trên dây nối) và **SLA/tự bỏ qua người duyệt quá hạn**.

### 2.19–2.27 Chín phân hệ KHÔNG có bộ API công khai độc lập (0 endpoint)
`Base Message` · `Base Reward` · `Base Referral` · `Base Test` · `Base Review` · `Base Process` · `Base Case` · `Base Run` · `Base Xspace`:
1. **Số endpoint:** **0** trên mục lục chính thức `help.base.vn/.../63000258324-base-public-api`. *(Xác nhận qua `search_web` không có collection Postman độc lập.)*
2. **Dựng khuôn vs chạy trên khuôn:** Không áp dụng (không hở API).
3. **CloneBase thiếu gì (chỉ dẫn theo tài liệu hướng dẫn đã có, ngoài vùng cấm):**
   - `Message` ↔ `chat`: thiếu video call, `@all`, trạng thái đóng kênh (`00-CHI-MUC-DOI-CHIEU.md`:76).
   - `Test` ↔ `training` (`tr_quizzes`): động cơ thi đã có nhưng gắn cứng vào khóa học, chưa có ngân hàng câu hỏi dùng chung (`DOI-CHIEU-TEST-KNOWLEDGE-CASE.md` §1).
   - `Case` ↔ `assets` (`ast_audits`): thiếu chu kỳ kiểm tra lặp lại (`DOI-CHIEU-TEST-KNOWLEDGE-CASE.md` §3).
   - `Process` ↔ `automation`: lớp không-mã bọc ngoài API công khai (`DOI-CHIEU-SERVICE-PROCESS.md`).
   - `Review` ↔ `kpi`: khác mô hình (KPI hành chính QĐ 09/2026 vs survey builder doanh nghiệp).
   - `Reward`, `Referral`, `Run`, `Xspace`: **không có phân hệ đối ứng**; *không có tài liệu API để đo hợp đồng dữ liệu*.

---

## 3. So sánh nhanh trục "mở khuôn qua API": Base vs Lark

| Tiêu chí | **Base (27 phân hệ đã đo)** | **Lark (19 nhóm đã đo + 3 nhóm cũ)** |
|---|---|---|
| Tổng endpoint trong phạm vi đo | **176 thực** *(182 mục thô; 16/27 có Postman)* | **980** (19 nhóm mới) + 339 (`corehr`/`apaas`/`performance`) |
| Endpoint tạo/sửa **trường tùy chỉnh** qua API | **0** | **Có — 6 chỗ** (`bitable`+`base` 24/52 = 46,2%, `task`, `vc`, `hire/eco_*`, `helpdesk`, `search`; cộng `approval` tạo mẫu) |
| Endpoint tạo/sửa **mẫu quy trình / biểu mẫu lõi** | **0** | **Đóng** đối với lõi (`corehr`, `performance`, `apaas`, 11 schema nội bộ `hire`) |
| Hợp đồng dữ liệu trả về trong tài liệu API | Nhiều bộ ghi *"No response body"* (Goal, Booking, Meeting, Wework, Service) | Khai báo TypeScript đầy đủ kiểu & enum trong `larksuite/node-sdk` |
| Phân hệ không hở API công khai trong phạm vi đo | **11/27** (`Drive`, `Knowledge`, `Message`, `Reward`, `Referral`, `Test`, `Review`, `Process`, `Case`, `Run`, `Xspace`) | *(cả 19 nhóm đã đo đều có SDK đầy đủ)* |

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
  booking="14010308/2s93K1oKD6"; asset_fin="26402107/2s9YsGiYxE"; inside="14010308/2s93CKPZyM";
  office="14010308/UUy4d5eu"; square="1345096/2sAXqs83S8"; service="24787730/2sB2cYcfdo";
  sign="10632027/TzsWsUrj"
}
foreach ($k in $colls.Keys) {
  $url = "https://documenter.gw.postman.com/api/collections/$($colls[$k])?segregateAuth=true&versionTag=latest"
  Invoke-WebRequest -Uri $url -OutFile "$dir\$k.json" -UseBasicParsing
}
# Duyet de quy item[] trong tung JSON (rieng asset_fin loc thu muc 1=Finance, 3=Expense,
# 4=BankFeeds, 5=Asset; service loc bo 5 muc nhap rong "New Request" + 1 duong /ajax/).
# Ket qua ngay 30/12/2026:
#   Dot 1 (11): table=3, workflow=14, request=10, wework=33, goal=23, drive=0,
#     meeting=3, booking=4, asset=17, inside=8, knowledge=0  (Tieu tong = 115)
#   Dot 2 (16): expense=21, finance=8, bankfeeds=3, square=4, sign=1, office=2,
#     service=22 thuc (28 tho), 9 phan he = 0  (Tieu tong = 61 thuc / 67 tho)
#   Tong (27 phan he) = 176 thuc (182 tho)
```

---

## 5. Giới hạn đo

- **Không đăng nhập, không chạm tenant thật của Ban QLDA.** Mọi kết luận về Base chỉ phản ánh đúng
  tài liệu Postman công khai tải ngày 30/12/2026 và các tài liệu hướng dẫn đã tổng hợp sẵn trong kho.
- **Không đọc mã nguồn CloneBase** (`crates/`, `server/`) để giữ cứng ranh giới lane Thiết kế; mọi
  nhận định phía CloneBase dẫn nguồn từ các tệp `DOI-CHIEU-*.md` đã có trong
  `platform-rust/docs/giao-dien/`. *(Ngoại lệ duy nhất theo đề bài đợt dài 2: đọc chỉ-đọc
  `tests/contract/tables-quyen/test-row-col.js`.)*
- **Chưa đưa vào bảng 27 phân hệ:** trong `asset_fin.json` còn thư mục `2. Base Income` (26 mục) —
  không nằm trong danh sách 27 phân hệ đã đối chiếu.
- **Không chạm** `citizen`, `gpmb`, `hrm`, `attendance`/`timeoff`, `payroll`, bảo hiểm, `recruit`
  (cả tài liệu lẫn mã).

---

## 6. Nhật ký tự soát ngày 30/12/2026 *(Việc 6 — đợt dài 2)*

Đã soát lại cả 4 tài liệu đo viết trong ngày 30/12 bằng kịch bản kiểm đếm trực tiếp trên JSON Postman,
tệp `.ts` trong `larksuite/node-sdk`, và `test-row-col.js`:

| Tài liệu | Lỗi / mâu thuẫn **thật** đã tìm thấy | Đã sửa thành |
|---|---|---|
| `DOI-CHIEU-BASE-API.md` | §0 dòng `Base Wework` ghi ước lượng `Ghi ~20 / Xóa 1 (dept)` | Kiểm đếm chính xác 33 endpoint: **Ghi 17 *(gồm 2 gỡ TV)* / Đọc 15 / Xóa 1 (`dept/remove`)** |
| `DOI-CHIEU-BASE-API.md` | §0 dòng `Base Goal` ghi `Ghi 13 / Xóa 0` (lệch +1) | Kiểm đếm chính xác 23 endpoint: **Ghi 12 / Đọc 11 / Xóa 0** |
| `DOI-CHIEU-BASE-API.md` | §0 dòng `Base Booking` & §2.8 ghi *"riêng `booking/list` dùng `access_token_v2`"* | Cả 4 endpoint đều dùng `access_token_v2` *(3 `GET` truyền qua query string)* |
| `DOI-CHIEU-BASE-API.md` | §2.18 `Base Service` chưa ghi rõ 4 mục `Finance` gọi sang `finance.base.com.vn` (3 trùng nghĩa với `Base Finance`) | Đã ghi rõ ngay dòng `Finance` ở §2.18 |
| `DOI-CHIEU-BASE-API.md` | Đoạn mở đầu điểm 2 & §3 vẫn dùng số liệu Lark đợt 1 (`8 nhóm / 608 / 3 chỗ mở`) | Đồng bộ thành **19 nhóm = 980 endpoint** (+339 cũ) và **6 chỗ mở CRUD (`bitable`+`base` 24/52 không phải phần rẻ)** |
| `DOI-CHIEU-BASE-API.md` | §2.1 ghi *"chưa kiểm tra lại lọc ô"* dù `test-row-col.js` đã kiểm `?filters=` và `?q=` | Cập nhật dẫn nguồn `test-row-col.js` |
| `DOI-CHIEU-BASE-API.md` | §4 script tái lập thiếu 4 collection đợt 2 (`office`, `square`, `service`, `sign`), tổng ghi `115` | Bổ sung đủ 13 collection JSON (lọc 12 bộ theo phạm vi 27 phân hệ), tổng **176 thực / 182 thô**; §5 ghi rõ còn thư mục `2. Base Income` (26 mục) chưa đưa vào bảng |
| `DOI-CHIEU-LARK-CON-LAI.md` | §2.9 vẫn ghi *"chưa mở `tests/contract/tables-quyen/`"* dù Việc 1 đợt dài 2 đã đọc trực tiếp `test-row-col.js` | Cập nhật dẫn nguồn `test-row-col.js` + liên kết [TABLES-BAT-KIP-BITABLE.md](TABLES-BAT-KIP-BITABLE.md) |
| `DOI-CHIEU-LARK-CON-LAI.md` | §3 & §4 vẫn ghi *"8 nhóm / 3 ngoại lệ / không nhóm nào làm lung lay"* mâu thuẫn với §2.9 (`bitable` 24/52) và §2.10 (19 nhóm = 980) | Đồng bộ thành **19 nhóm = 980**, **6 chỗ mở CRUD** (`bitable`+`base` **không phải phần rẻ**), nêu rõ đã tinh chỉnh nhận định lõi ở `BANG-DOI-CHIEU-CUOI.md` |
| `DOI-CHIEU-LARK-CON-LAI.md` | §5 vẫn ghi *"Chưa đo `calendar`, `minutes`, `im` sâu, `helpdesk`"* dù cả 4 đã đo ở §2.10 | Gỡ 4 nhóm đã đo khỏi danh sách chưa đo |
| `DOI-CHIEU-LARK-CON-LAI.md` | §6 script tái lập chỉ có 8 nhóm đợt 1 | Mở rộng đủ **19 nhóm**, kiểm đếm lại ra đúng **980** |
| `CON-BAO-NHIEU-NUA.md` | Mở đầu & toàn bộ §1 (§1.1–§1.3) vẫn để số liệu đợt 1 (`Base 115`, `Lark 608`, `3 ngoại lệ mở (phần rẻ)`), tự mâu thuẫn với §0 và §5 cùng tệp | Đồng bộ mở đầu + §1.1 (27 phân hệ = **176 thực / 182 thô**) + §1.2 (19 nhóm = **980**, 6 chỗ mở) + §1.3 |
| `CON-BAO-NHIEU-NUA.md` | §3 dòng `tables` ghi *"chưa chấm lại commit `fc6c181`"* | Cập nhật theo `test-row-col.js` & liên kết [TABLES-BAT-KIP-BITABLE.md](TABLES-BAT-KIP-BITABLE.md) |
| `TABLES-BAT-KIP-BITABLE.md` | **Không tìm thấy mâu thuẫn hay số liệu sai** *(đã kiểm chéo `view_type`, `auto_serial`, `currency`, `PUBLIC_FORM_TYPES`, 12 hàm, `test-row-col.js:111`)* | Không bịa lỗi; chỉ bổ sung liên kết tới 3 tệp mockup Việc 2 ở §3 |

*(Mục còn chưa kiểm chứng được, ghi thẳng thay vì suy đoán: giao diện quản trị thực tế của Base/Lark,
và mã nguồn `crates/`/`server/` + 5 phân hệ vùng cấm.)*
