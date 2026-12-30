# Đối chiếu Lark (Lark Suite) ↔ CloneBase

Đo 29/12/2026. Đây là **lần đầu đo CHỨC NĂNG của Lark**. Trước phiên này, thư mục
`platform-rust/docs/lark/` (58 tệp) chỉ chứa **thiết kế giao diện** — design token, UI parity,
accessibility, build handoff — tức *dáng vẻ*, không phải *chức năng*. Phiên này không chạm thư mục đó.

**Ba nguồn, theo thứ tự tin cậy:**

1. **Khai báo API trong SDK chính thức của Lark** — `larksuite/node-sdk` thư mục `code-gen/projects/`
   (mã tự sinh từ định nghĩa API, mỗi tệp một *business domain*) và `larksuite/oapi-sdk-python`
   thư mục `lark_oapi/api/`. Đây là **khai báo đầy đủ**, không phải kết quả grep: đọc được đúng
   phương thức HTTP, đúng đường dẫn, đúng tên trường và đúng **enum** của từng trường.
2. **Tài liệu Open Platform** — `open.larksuite.com/document/...` (đọc bằng trình duyệt trong app).
3. **Trung tâm trợ giúp** — `www.larksuite.com/hc/en-US/...` (tài liệu hướng dẫn người dùng).

Mã CloneBase đọc **khai báo đầy đủ** (`CREATE TABLE`, `const`, danh sách enum), **không đếm bằng grep**.

> **Vì sao dùng SDK làm nguồn số 1.** Trang `server-api-list` của Lark **dựng từng phần theo lúc
> cuộn** — `get_page_text` lần đầu chỉ trả về nhóm *Contacts* rồi dừng, hệt bẫy Postman mà phiên đo
> Base Goal đã ghi thành **quy tắc 5**. Thanh điều hướng bên trái cũng ảo hóa: bấm mở một nhóm thì
> nhóm khác biến khỏi DOM. SDK thì là tệp tĩnh, đọc một lần là đủ và đếm được.

---

## 0. Phạm vi đã phủ — ĐỌC TRƯỚC

Lark rất lớn: **59 nhóm API** (business domain) trong SDK. Phiên này tải **30 nhóm** và đếm được
**1.454 endpoint** trong 30 nhóm đó — 29 nhóm còn lại chưa tải, nên **tổng thật lớn hơn 1.454**.

| | |
|---|---|
| **Đo sâu (khai báo trường + enum)** | Approval, Attendance, Base/Bitable, OKR, Directory/Trust Party, Admin |
| **Đo cạn (chỉ đếm endpoint + đường dẫn)** | 24 nhóm còn lại đã tải: acs, admin, apaas, base, board, calendar, compensation, contact, corehr, directory, docx, drive, helpdesk, hire, im, mail, mdm, moments, payroll, performance, report, sheets, task, vc, wiki |
| **CHƯA ĐO (kể cả đếm)** | aily, agent, baike, block, bot, cardkit, docs, document_ai, ehr, elearning, human_authentication, meeting_room, passport, personal_settings, security_and_compliance, spark, speech_to_text, translation, unified_kms, verification, workplace — và **toàn bộ giao diện sản phẩm** (Approval Admin, Base editor, Admin Console) vì không có tài khoản *(đính chính 30/12: `lingo`=14, `minutes`=8, `search`=15 đã đo ở [DOI-CHIEU-LARK-CON-LAI.md](DOI-CHIEU-LARK-CON-LAI.md) §2.10)* |

Mục 9 nói rõ từng thứ chưa đo và vì sao nó quan trọng.

---

## 1. Bản đồ: ứng dụng con của Lark ↔ phân hệ CloneBase

### 1.1 Hai cách Lark tự mô tả mình — và chúng KHÔNG giống nhau

**Theo Trung tâm trợ giúp** (`larksuite.com/hc/en-US`, mục *Using Lark*), Lark bản quốc tế có đúng
**12 mảng**: Account and Settings · Lark AI · Messenger · Meetings · Meeting Room · Docs · Base ·
Email · Approval · Attendance · Workplace · Admin Console.

**Theo SDK**, Lark hở **59 nhóm API**:

```
acs · admin · agent · aily · apaas · application · approval · attendance · auth · authen ·
baike · base · bitable · block · board · bot · calendar · cardkit · compensation · contact ·
corehr · directory · docs · document_ai · docx · drive · ehr · elearning · helpdesk · hire ·
human_authentication · im · lingo · mail · mdm · meeting_room · minutes · moments · okr ·
optical_char_recognition · passport · payroll · performance · personal_settings · report ·
search · security_and_compliance · sheets · spark · speech_to_text · task · tenant ·
translation · trust_party · unified_kms · vc · verification · wiki · workplace
```

**Khoảng cách giữa hai danh sách chính là mô hình bán hàng của Lark.** OKR, Performance (đánh giá),
Hire (tuyển dụng), Payroll (lương), CoreHR (nhân sự lõi), Compensation (đãi ngộ) **đều có API**
nhưng **không nằm trong 12 mảng của Trung tâm trợ giúp** — đó là bộ **Lark People** bán riêng.
Lark bán một **lõi nhỏ** (chat, họp, tài liệu, Base, mail, duyệt, chấm công) rồi bán thêm HR.
CloneBase thì gói **29 phân hệ trong một**.

### 1.2 Bảng ánh xạ

| Ứng dụng con Lark | Số endpoint | Phân hệ CloneBase | Nhận xét |
|---|---|---|---|
| **Approval** (duyệt) | 46 | `requests` + `workflow` | Lark gộp làm một; CloneBase tách *đề xuất* và *phiếu quy trình*. Xem mục 2 |
| **Attendance** (chấm công) | 39 | `attendance` | Xem mục 3 |
| **Bitable / Base** (CSDL) | 49 + 3 | `tables` | Xem mục 4 |
| **OKR** | 37 | `goals` | Xem mục 5 |
| **im** (Messenger) | 74 | `chat` | Chưa đo sâu |
| **docx + docs + sheets** | 19 + ? + 27 | `docs` | `docs` của CloneBase là **văn bản đến/đi** (hành chính), KHÔNG phải trình soạn thảo cộng tác. Lệch nghĩa, xem 1.3 |
| **drive** | 64 | `drive` | Chưa đo sâu |
| **wiki** | 16 | `news` (`news_kb_*` + `news_library`) | **Đính chính 30/12:** trước ghi *"Không có đối ứng"*, thực tế đã có kho tri thức + xác nhận đã đọc ở phân hệ `news` ([chi tiết](DOI-CHIEU-LARK-CON-LAI.md)) |
| **calendar** | 44 | `meetings` + `booking` | Lark tách lịch (calendar) khỏi phòng họp (meeting_room); CloneBase gộp đặt phòng/xe vào `booking` |
| **vc** (hội nghị truyền hình) | 113 | `meetings` | CloneBase **không có cầu truyền hình**, chỉ quản lý cuộc họp |
| **meeting_room** | chưa đếm | `booking` | |
| **minutes** (biên bản tự động) | **8** | — | Đã đo 30/12 (`v1`: 8, GET 5 / POST 3). **Không có đối ứng** (CloneBase có biên bản họp thủ công trong `meetings`) |
| **mail** | 107 | — | **Không có đối ứng** (CloneBase gửi mail ra ngoài, không phải hộp thư) |
| **task** | 80 | `tasks` | Chưa đo sâu |
| **moments** (bảng tin nội bộ) | 1 | `news` | API Lark gần như không hở gì; CloneBase `news` dày hơn nhiều |
| **helpdesk** | 50 | — | **Không có đối ứng** |
| **corehr** | **269** | `hrm` | Nhóm API lớn nhất của Lark. Chưa đo sâu |
| **hire** (tuyển dụng) | **182** | `recruit` | Đã đo 30/12: `v1` = 179 (khớp) **+ 3 endpoint `v2` Lark mới thêm** ([chi tiết](DOI-CHIEU-LARK-CON-LAI.md)) |
| **payroll** | 12 | `payroll` | API Lark mỏng, sản phẩm chưa rõ |
| **performance** (đánh giá) | 21 | `kpi` | Chưa đo sâu |
| **compensation** | 21 | `payroll` (một phần) | |
| **elearning** | 0 (stub) | `training` | Lark **chưa hở API nào** |
| **board** (bảng trắng) | 7 | — | **Không có đối ứng** |
| **baike / lingo** (từ điển nội bộ) | **14** (`lingo`) | — | Đã đo 30/12 ([DOI-CHIEU-LARK-CON-LAI.md](DOI-CHIEU-LARK-CON-LAI.md) §2.10). **Không có đối ứng** |
| **acs** (kiểm soát ra vào cửa) | 14 | — | **Không có đối ứng** (phần cứng) |
| **apaas** (nền tảng low-code) | **49** | — | **Không có đối ứng.** Xem mục 6 — đây là bằng chứng nặng nhất |
| **aily / spark / agent** (AI) | chưa đếm | — | **Không có đối ứng** |
| **contact + directory** | 71 + 21 | `admin` (danh bạ) | Xem mục 7 |
| **admin** | 14 | `admin` | Lark chỉ hở audit log, huy hiệu, đặt lại mật khẩu, thống kê dùng |
| **tenant + trust_party** | 2 + 5 | — | Xem mục 7 |
| **mdm** (dữ liệu chủ) | 4 | — | **Không có đối ứng** |
| **report** | 3 | `dashboard` (một phần) | |
| **security_and_compliance** | chưa đếm | `admin` (nhật ký bảo mật) | |
| **workplace** (trang chủ tùy biến) | chưa đếm | `portal` | Chưa đo sâu |

### 1.3 Phân hệ CloneBase mà Lark KHÔNG CÓ ĐỐI ỨNG NÀO

Đây là phần "đúng nghiệp vụ cơ quan nhà nước" mà cả Lark lẫn Base đều không có:

| Phân hệ CloneBase | Vì sao Lark không có |
|---|---|
| `citizen` — tiếp công dân, đơn thư | Nghiệp vụ hành chính công, không có trong sản phẩm doanh nghiệp |
| `gpmb` — bồi thường, giải phóng mặt bằng | Như trên |
| `ipm` — quản lý dự án đầu tư xây dựng | Như trên |
| `docs` — **văn bản đến / văn bản đi, số hiệu, sổ công văn** | Lark "Docs" là trình soạn thảo cộng tác, hoàn toàn khác nghĩa |
| `esign` — ký số hồ sơ | Lark không có; thị trường Lark dùng app bên thứ ba (DocuSign…) |
| `assets` — tài sản công, kiểm kê | Không có |
| `delegation` — ủy quyền | Lark có chuyển/ủy nhiệm trong từng app (duyệt, lịch), **không có phân hệ ủy quyền chung** |
| `onboarding`, `portal`, `holidays` | Lark có rải rác trong corehr / workplace |

→ **Chốt một điều cho mục tiêu "bán được cho cơ quan khác":** bốn phân hệ `citizen`, `gpmb`, `ipm`
và `docs` (công văn) là thứ **không mua được của Lark lẫn Base**. Đó là chỗ CloneBase có giá trị
không thể thay thế. Phần còn lại là chỗ phải cạnh tranh.

---

## 2. Lark Approval ↔ CloneBase `requests`

### 2.1 Lark có gì

**46 endpoint** `/open-apis/approval/v4/*` trên 8 tài nguyên: `approval` (định nghĩa) · `instance`
(phiếu) · `task` (việc duyệt) · `instance_comment` · `external_approval` · `external_instance` ·
`external_task` · `district` (đơn vị hành chính).
Nguồn: [Overview](https://open.larksuite.com/document/server-docs/approval-v4/approval-overview),
[Resource introduction](https://open.larksuite.com/document/server-docs/approval-v4/approval/overview-of-approval-resources).

**Định nghĩa duyệt là một BỘ DỰNG.** `POST /approval/v4/approvals` nhận:

| Trường | Nội dung |
|---|---|
| `form.form_content` | JSON danh sách widget — **đây là bộ dựng biểu mẫu** |
| `node_list[]` | Danh sách nút quy trình (phần tử đầu là `START`, cuối là `END`) |
| `settings` | `revert_interval`, `revert_option`, `reject_option`, `quick_approval_option`, `overtime_disable`, `overtime_notice_time`, `overtime_close_time`, `overtime_recover_time` |
| `config` | `can_update_viewer` / `can_update_form` / `can_update_process` / `can_update_revert` — **ai được sửa gì ở hậu đài** |
| `viewers[]` | Ai được khởi tạo (USER / DEPARTMENT / TENANT / NONE) |
| `i18n_resources[]` | **16 ngôn ngữ** (có `vi-VN`) |
| `process_manager_ids[]` | Quản trị quy trình |

**23 loại widget** ([Resource introduction](https://open.larksuite.com/document/server-docs/approval-v4/approval/overview-of-approval-resources),
[Form control parameters](https://open.larksuite.com/document/uAjLw4CM/ukTMukTMukTM/reference/approval-v4/approval/approval-definition-form-control-parameters)):
`input` · `textarea` · `number` · `amount` (17 loại tiền, hoa/thường, dấu phân cách, số lẻ, min/max) ·
`date` · `dateInterval` · `radioV2` · `checkboxV2` · `address` · `contact` · `text` (mô tả) ·
`fieldList` (bảng chi tiết) · **`formula`** · `image` · `attachmentV2` · `connect` (liên kết phiếu
duyệt khác) · `telephone` · **`serialNumber`** (số hiệu) · **`mutableGroup` (lấy dữ liệu từ Base)** ·
và 5 **nhóm widget nghiệp vụ**: `leaveGroupV2` (nghỉ phép) · `workGroup` (làm thêm) ·
`tripGroup` (công tác) · `outGroup` (ra ngoài) · `shiftGroupV2` (đổi ca) · `remedyGroup` (giải trình công).

**Nút quy trình** (`approval_node`):

```
id, name,
node_type: "AND" | "OR" | "SEQUENTIAL",
approver[]: { type: Supervisor | SupervisorTopDown | DepartmentManager
                   | DepartmentManagerTopDown | Personal | Free, user_id, level },
ccer[]:     { cùng enum },
privilege_field: { writable: [id...], readable: [id...] },
approver_chosen_multi, approver_chosen_range[]: { type: ALL|PERSONAL|ROLE, id_list },
starter_assignee: "STARTER" | "AUTO_PASS" | "SUPERVISOR" | "DEPARTMENT_MANAGER"
```

**Hai giới hạn Lark tự ghi rõ**, rất đáng chú ý:

- *"The API method does not support setting conditional branches. If you need to set conditional
  branches, please go to Approval Admin to create the approval definition."*
- 9 widget **không dựng được qua API** (`formula`, `mutableGroup`, `serialNumber`, `shiftGroupV2`,
  `leaveGroupV2`, `workGroup`, `tripGroup`, `outGroup`) — *"please proceed to Lark Approval Admin"*.

→ Nhắc lại **quy tắc 2**: API mỏng không có nghĩa sản phẩm mỏng. Rẽ nhánh điều kiện và công thức
**CÓ trong sản phẩm**, chỉ là không hở ra API.

### 2.2 CloneBase có gì

| | CloneBase |
|---|---|
| Định nghĩa | `req_types` — `fields` JSON + `steps` JSON + `allow_users`/`allow_depts`/`allow_roles` + bộ đếm số hiệu ([0005_requests.sql:8](../../crates/platform-core/migrations/0005_requests.sql#L8)) |
| Loại trường | **15**, hằng `FIELD_TYPES` ([requests/fields.rs:9](../../crates/platform-web/src/requests/fields.rs#L9)): `text` `textarea` `richtext` `number` `money` `formula` `date` `datetime` `select` `checkbox` `user` `users` `table` `files` `table_ref` |
| Loại người duyệt | **8**, hằng `APPROVER_TYPES` ([requests/flow.rs:16](../../crates/platform-web/src/requests/flow.rs#L16)): `direct_manager` `dept_head` `dept_leader` `director` `user` `users` `role` `flexible` |
| Chế độ bước | **3**, hằng `STEP_MODES` ([requests/flow.rs:26](../../crates/platform-web/src/requests/flow.rs#L26)): `sequential` `parallel` `any` |
| Rẽ nhánh điều kiện | **Có, ở API** — `req_steps.cond_json` + `condition_text` ([0005_requests.sql:72](../../crates/platform-core/migrations/0005_requests.sql#L72)); loại trường dùng được làm điều kiện: hằng `COND_TYPES` ([requests/fields.rs:35](../../crates/platform-web/src/requests/fields.rs#L35)) |
| Trường do người duyệt điền | `approver_step` trên từng trường ([requests/fields.rs:1027](../../crates/platform-web/src/requests/fields.rs#L1027)) |
| Ký số tại bước | `req_steps.require_sign` ([0122_goi02_requests.sql:14](../../crates/platform-core/migrations/0122_goi02_requests.sql#L14)) |
| SLA | `sla_hours` / `due_at` / `overdue_at` / `reminded_at` / `soon_reminded_at` / `escalated_at` theo **từng bước** |
| Xin ý kiến | `req_consults` ([0122_goi02_requests.sql:6](../../crates/platform-core/migrations/0122_goi02_requests.sql#L6)) |
| Số hiệu văn bản | `counter_enabled` / `counter_pattern` / `counter_start` / `counter_value`, phiếu giữ `code` + `code_year` + `code_seq` |

### 2.3 KHÁC BIỆT THẬT — Approval

| # | Khác biệt | Lark (bằng chứng) | CloneBase (bằng chứng) |
|---|---|---|---|
| 1 | **Quyền đọc/ghi từng trường theo từng nút** | `privilege_field: { writable[], readable[] }` trên mỗi `approval_node` | Chỉ có **một chiều**: `approver_step` gán trường cho bước nào điền ([fields.rs:1027](../../crates/platform-web/src/requests/fields.rs#L1027)). **Không có danh sách `readable`** — không giấu được trường khỏi một người duyệt |
| 2 | **Leo cấp tự động lên nhiều tầng** | `SupervisorTopDown` / `DepartmentManagerTopDown` + `level` | 4 cấp **đặt tên cứng** (`direct_manager`, `dept_head`, `dept_leader`, `director`), không có "đi lên N tầng" ([flow.rs:16](../../crates/platform-web/src/requests/flow.rs#L16)) |
| 3 | **Xử lý khi không tìm ra người duyệt** | `starter_assignee: STARTER / AUTO_PASS / SUPERVISOR / DEPARTMENT_MANAGER` | `resolve_step` trả danh sách rỗng ([flow.rs:519](../../crates/platform-web/src/requests/flow.rs#L519)), không có chiến lược dự phòng khai báo được |
| 4 | **Đa ngôn ngữ ở tầng dữ liệu** | `i18n_resources` 16 locale; mọi nhãn widget là khóa `@i18n@` | Tiếng Việt cứng trong nhãn hằng. **Chặn bán ra ngoài nước** |
| 5 | **Khóa quyền sửa định nghĩa** | `config.can_update_form` / `can_update_process` / `can_update_viewer` / `can_update_revert` | Không có — ai sửa được loại đề xuất thì sửa được tất cả |
| 6 | **Hẹn giờ tự xử lý phiếu quá hạn** | `settings.overtime_notice_time` / `overtime_close_time` / `overtime_recover_time` (nhắc → tự đóng → tự khôi phục) | SLA chỉ **nhắc và leo cấp**, không tự đóng phiếu |
| 7 | **Lấy lựa chọn từ nguồn ngoài, có liên động** | `externalData: { externalUrl, token, key, linkageConfigs[], externalDataLinkage }` trên `radioV2`/`checkboxV2` | `table_ref` lấy từ **bảng dữ liệu nội bộ**, không gọi được URL ngoài |
| 8 | **17 loại tiền tệ** | `amount.option.currencyRange` | `money` = **đồng Việt Nam, kèm đọc thành chữ** ([fields.rs:9](../../crates/platform-web/src/requests/fields.rs#L9)). Lark **không có** "bằng chữ" tiếng Việt |
| 9 | **Rẽ nhánh điều kiện qua API** | **KHÔNG có** (Lark tự ghi) — chỉ làm ở Approval Admin | **CÓ qua API**: `cond_json` + nhóm điều kiện ([flow.rs:541](../../crates/platform-web/src/requests/flow.rs#L541)) |
| 10 | **Ký số tại bước duyệt** | Không có trong API duyệt | `require_sign` ([0122_goi02_requests.sql:14](../../crates/platform-core/migrations/0122_goi02_requests.sql#L14)) |
| 11 | **Số hiệu văn bản theo năm** | `serialNumber` là widget nhưng **không dựng được qua API** | `counter_pattern` + `code_year` + `code_seq`, khóa duy nhất trên `code` ([0005_requests.sql:67](../../crates/platform-core/migrations/0005_requests.sql#L67)) |
| 12 | **Nhóm widget nghiệp vụ nối thẳng vào Chấm công** | `leaveGroupV2` lấy loại phép từ *Leave Management*, tự tính số ngày; `workGroup` nối quy tắc làm thêm | CloneBase tách hẳn `timeoff` / `attendance` thành phân hệ riêng, nối bằng sự kiện tự động hóa |
| 13 | **Duyệt bên thứ ba** (đồng bộ phiếu từ hệ thống khác vào ứng dụng Duyệt của Lark) | `external_approval` + `external_instance` + `external_task` (4 endpoint) | Không có khái niệm phiếu ngoài |
| 14 | **Danh mục đơn vị hành chính dùng chung** | `GET /approval/v4/districts` + `POST /districts/search` | Danh mục địa bàn nằm rải trong `gpmb/config.rs` (đang treo, xem `QUYET-DINH-DA-DON-VI.md`) |

---

## 3. Lark Attendance ↔ CloneBase `attendance`

### 3.1 Lark có gì

**39 endpoint** `/open-apis/attendance/v1/*` trên 17 tài nguyên: `shift` · `group` · `user_daily_shift`
· `user_task` · `user_flow` · `user_task_remedy` · `user_approval` · `user_stats_data` ·
`user_stats_field` · `user_stats_view` · `user_setting` · `approval_info` · `archive_rule` ·
`leave_accrual_record` · `leave_employ_expire_record` · `file`.
Nguồn: [Overview](https://open.larksuite.com/document/uAjLw4CM/ukTMukTMukTM/reference/attendance-v1/overview).

**Ba loại nhóm chấm công**: *fixed shift* (giờ cố định) · *scheduled shift* (xếp ca) · *flexible shift*
(tự do trong khung giờ). **Hai cách điểm danh** theo tài liệu: GPS và **Wi-Fi (tên + địa chỉ MAC)**.

`POST /attendance/v1/groups` nhận **khoảng 60 trường cấu hình**. Những cụm đáng kể:

| Cụm | Trường |
|---|---|
| Phạm vi thành viên | `bind_dept_ids` / `except_dept_ids` / `bind_user_ids` / `except_user_ids`, và `need_punch_members[]` / `no_need_punch_members[]` với `scope_group_list` (lọc theo **trường tùy chỉnh** của nhân sự: `custom_field_ID`, `custom_field_obj_type`) |
| Chống gian lận | `anti_cheat_punch_config`: `check_cheat_software_punch` (phần mềm giả vị trí) · `check_buddy_punch` (**chấm hộ**) · `check_simulate_wifi_punch` (giả Wi-Fi) · `check_change_device_punch` + `allow_change_device_num` · `suspected_cheat_handle_method` |
| Nhận diện khuôn mặt | `face_punch`, `face_punch_cfg`, `face_live_need_action` (**yêu cầu cử động**), `face_downgrade`, `replace_basic_pic`; ảnh gốc ở `user_setting.face_key` |
| Thiết bị phần cứng | `machines[]: { machine_sn, machine_name }` |
| Địa điểm | `locations[]: { location_type, latitude, longitude, ssid, bssid, map_type, address, ip, feature, gps_range }` — **một mảng gồm cả GPS, Wi-Fi và IP** |
| Ra ngoài chấm công | `allow_out_punch` + 6 công tắc (cần duyệt / duyệt sau / cần ghi chú / cần ảnh / cho giấu địa chỉ / cho sửa địa chỉ) + `adjust_range` |
| Giải trình (remedy) | `allow_remedy`, `remedy_limit_count`, `remedy_date_num`, 4 loại được giải trình, `remedy_period_type` |
| Ca linh hoạt | `free_punch_cfg: { free_start_time, free_end_time, punch_day, work_hours_demand, work_hours, free_clock_setting }` |
| Nghỉ / ra ngoài / công tác có phải chấm không | `leave_need_punch_cfg`, `go_out_need_punch_cfg`, `travel_need_punch_cfg` — mỗi cụm 5 ngưỡng phút (muộn tính muộn / muộn tính thiếu / sớm tính sớm / sớm tính thiếu / ngoài ca) |
| Vào/ra tổ chức | `member_status_change`: 4 công tắc cho ngày vào làm và ngày nghỉ việc |
| Khác | `time_zone` **theo nhóm**, `org_change_auto_adjust` (đổi cơ cấu thì tự điều chỉnh), `overtime_clock_cfg`, `clock_in_abnormal_settings` |

`POST /attendance/v1/shifts` (ca làm việc):

```
shift_name, punch_times (số CẶP chấm trong ca), is_flexible, flexible_minutes, flexible_rule[],
punch_time_rule[]: { on_time, off_time, late_minutes_as_late, late_minutes_as_lack,
                     on_advance_minutes, early_minutes_as_early, early_minutes_as_lack,
                     off_delay_minutes, late_minutes_as_serious_late, no_need_on, no_need_off },
late_off_late_on_rule[]: { late_off_minutes, late_on_minutes },
rest_time_rule[], overtime_rule[], overtime_rest_time_rule[], day_type,
shift_middle_time_rule, shift_attendance_time_config, rest_time_flexible_configs[]
```

### 3.2 CloneBase có gì

16 bảng `att_` ([0018_attendance.sql](../../crates/platform-core/migrations/0018_attendance.sql)):
`att_shifts`([:5](../../crates/platform-core/migrations/0018_attendance.sql#L5)) ·
`att_groups`([:16](../../crates/platform-core/migrations/0018_attendance.sql#L16)) ·
`att_schedules`([:25](../../crates/platform-core/migrations/0018_attendance.sql#L25)) ·
`att_punches`([:34](../../crates/platform-core/migrations/0018_attendance.sql#L34)) ·
`att_imports` · `att_corrections`([:48](../../crates/platform-core/migrations/0018_attendance.sql#L48)) ·
`att_overtime`([:58](../../crates/platform-core/migrations/0018_attendance.sql#L58)) ·
`att_swaps`([:70](../../crates/platform-core/migrations/0018_attendance.sql#L70)) ·
`att_timesheets`([:78](../../crates/platform-core/migrations/0018_attendance.sql#L78)) · `att_history` ·
`att_locations`([:92](../../crates/platform-core/migrations/0018_attendance.sql#L92)) ·
`att_punch_policies`([:96](../../crates/platform-core/migrations/0018_attendance.sql#L96)) ·
`att_open_shifts`([:101](../../crates/platform-core/migrations/0018_attendance.sql#L101)) +
`att_open_claims`([:106](../../crates/platform-core/migrations/0018_attendance.sql#L106)) ·
`att_unavailability`([:110](../../crates/platform-core/migrations/0018_attendance.sql#L110)) ·
`att_schedule_locks`([:114](../../crates/platform-core/migrations/0018_attendance.sql#L114)) ·
`att_confirmations`([:118](../../crates/platform-core/migrations/0018_attendance.sql#L118)) ·
`att_sheet_approvals`([:123](../../crates/platform-core/migrations/0018_attendance.sql#L123)).

**5 cách kiểm tra chấm công**, hằng `PUNCH_MODES` ([attendance/svc.rs:30](../../crates/platform-web/src/attendance/svc.rs#L30)):
`ip` (dải IP mạng cơ quan) · `gps` (bán kính địa điểm) · `ip_or_gps` · **`ip_and_gps`** · `none`.

### 3.3 KHÁC BIỆT THẬT — Attendance

| # | Khác biệt | Lark (bằng chứng) | CloneBase (bằng chứng) |
|---|---|---|---|
| 1 | **Chống gian lận chấm công** | `anti_cheat_punch_config` 7 trường, có cả phát hiện **chấm hộ** và **giả Wi-Fi** | Không có. `att_punches` ghi `ip`, `device`, `user_agent`, `accuracy`, `distance` nhưng **không có luật chặn nào** ([0018_attendance.sql:34](../../crates/platform-core/migrations/0018_attendance.sql#L34)) |
| 2 | **Nhận diện khuôn mặt, có yêu cầu cử động** | `face_punch`, `face_live_need_action`, `user_setting.face_key` | Không có |
| 3 | **Máy chấm công phần cứng** | `machines[]` + `attendance_machine` là domain riêng | Không có — chỉ nhập Excel (`att_imports`) |
| 4 | **Chấm công theo Wi-Fi (SSID/BSSID)** | `locations[].ssid` / `.bssid` | Không có. CloneBase dùng **dải IP** thay thế, và có thêm chế độ **`ip_and_gps`** (bắt buộc cả hai) mà API Lark không hở ([svc.rs:30](../../crates/platform-web/src/attendance/svc.rs#L30)) |
| 5 | **Nhiều cặp chấm trong một ca, mỗi cặp một bộ ngưỡng** | `punch_times` + `punch_time_rule[]` | Một ca = **một** `start_time`/`end_time` + một `break_start`/`break_end` + `late_grace`/`early_grace` ([0018_attendance.sql:5](../../crates/platform-core/migrations/0018_attendance.sql#L5)) |
| 6 | **Mức "muộn nghiêm trọng"** | `late_minutes_as_serious_late` (ngưỡng phút thứ ba, sau `late` và `lack`) | Chỉ có **một** ngưỡng `late_grace`. Bù lại, hằng `DAY_STATUS` có **14 trạng thái ngày** — `off` `holiday` `extra` `leave` `business` `leave_business` `future` `ongoing` `absent` `incomplete` `present` `late` `early` `late_early` ([attendance/svc.rs:25](../../crates/platform-web/src/attendance/svc.rs#L25)) — **nhiều hơn** những gì API Lark hở, nhưng **không có mức muộn nghiêm trọng** |
| 7 | **Ca linh hoạt / tự do** | `is_flexible`, `flexible_rule[]`, `free_punch_cfg` với `work_hours_demand` | Không có. Mọi ca đều có giờ cố định |
| 8 | **Về muộn thì hôm sau được vào muộn** | `late_off_late_on_rule[]` | Không có |
| 9 | **Nghỉ / ra ngoài / công tác có phải chấm không** | 3 cụm `*_need_punch_cfg`, mỗi cụm 5 ngưỡng | Không có cấu hình tương ứng |
| 10 | **Múi giờ theo nhóm** | `group.time_zone` bắt buộc | Không có — giờ địa phương cứng (`datetime('now','localtime')` ở mọi `DEFAULT`) |
| 11 | **Tự điều chỉnh khi đổi cơ cấu tổ chức** | `org_change_auto_adjust`, `member_status_change` 4 công tắc | Không có |
| 12 | **Bảng thống kê cấu hình được** | `user_stats_field` + `user_stats_view` (PUT sửa view) + `archive_rule` | `att_timesheets.snapshot` là **ảnh chụp cứng**, không cấu hình được cột |
| 13 | **Phép tích lũy và phép hết hạn** | `leave_accrual_record` (PATCH) + `leave_employ_expire_record` | Nằm ở phân hệ `timeoff` — **chưa đo trong phiên này** |
| 14 | **Lọc thành viên theo trường tùy chỉnh nhân sự** | `scope_group_list.custom_field_ID` | Chỉ theo `att_group_members` (danh sách người) hoặc phòng ban |
| 15 | **Ký duyệt bảng công theo cấp** | Không có trong API | `att_sheet_approvals(month, level, department_id)` ([:123](../../crates/platform-core/migrations/0018_attendance.sql#L123)) |
| 16 | **Nhân viên tự xác nhận bảng công của mình, có nhắc và có hạn** | Không có trong API | `att_confirmations` + `att_confirm_reminders` + `confirm_deadline` ([:118](../../crates/platform-core/migrations/0018_attendance.sql#L118), [:84](../../crates/platform-core/migrations/0018_attendance.sql#L84)) |
| 17 | **Khóa / mở khóa bảng công theo tháng, có lý do mở** | Không có trong API | `att_timesheets`: `locked_at`, `approved_at`, `unlock_reason`, `returned_by`, `return_reason` ([:78](../../crates/platform-core/migrations/0018_attendance.sql#L78)) |
| 18 | **Chợ ca mở — đăng ca trống, nhân viên tự đăng ký, có duyệt** | Không có | `att_open_shifts` + `att_open_claims` ([:101](../../crates/platform-core/migrations/0018_attendance.sql#L101)) |
| 19 | **Báo bận trước / khóa xếp ca theo khoảng ngày** | Không có | `att_unavailability` + `att_schedule_locks` ([:110](../../crates/platform-core/migrations/0018_attendance.sql#L110)) |
| 20 | **Làm thêm: chọn trả tiền hay nghỉ bù hay cả hai, tách giờ đêm, có giờ thực tế đối chiếu** | `workGroup` của Approval có `LEAVE/PAY/NONE` nhưng API Attendance không hở quy tắc | `att_overtime`: `comp_mode` (hằng `OT_COMP` = pay / comp / **both**, [svc.rs:37](../../crates/platform-web/src/attendance/svc.rs#L37)), `night_hours`, `day_type`, `actual_start`/`actual_end`/`actual_hours`/`actual_check`, `comp_grant_id`, `revoked_reason` ([:58](../../crates/platform-core/migrations/0018_attendance.sql#L58)) |

**Đọc bảng này ra một câu:** Lark mạnh ở **thu thập** (chống gian lận, phần cứng, khuôn mặt, Wi-Fi,
ca linh hoạt). CloneBase mạnh ở **chốt sổ** (xác nhận, khóa tháng, duyệt theo cấp, nghỉ bù, giờ đêm,
giờ thực tế). Đó đúng là hai nghiệp vụ khác nhau: Lark làm cho doanh nghiệp nhiều ca; CloneBase làm
cho cơ quan phải **ký bảng công hằng tháng**.

---

## 4. Lark Base / Bitable ↔ CloneBase `tables`

### 4.1 Lark có gì

**49 endpoint** `bitable/v1` + **3 endpoint** `base/v2` (phân quyền nâng cao 2.0), trên 13 tài nguyên:
`app` · `app_table` · `app_table_field` · `app_table_field_group` · `app_table_view` ·
`app_table_record` · `app_table_form` · `app_table_form_field` · `app_role` · `app_role_member` ·
`app_dashboard` · `app_workflow` · `app_block_workflow`.

**24 loại trường** (`ui_type`): `Text` `Barcode` `Number` `Progress` `Currency` `Rating`
`SingleSelect` `MultiSelect` `DateTime` `Checkbox` `User` `GroupChat` `Phone` `Url` `Attachment`
`SingleLink` `Formula` `DuplexLink` `Location` `CreatedTime` `ModifiedTime` `CreatedUser`
`ModifiedUser` `AutoNumber`.

Thuộc tính trường (`property`) khai báo được: `formula_expression` · `auto_serial` (tùy biến hoặc
tăng dần, ghép `system_number` / `fixed_text` / `created_time`) · `filter_info` (lọc bản ghi cho
trường tra cứu, 9 toán tử) · `location.input_type` · `rating.symbol` · `currency_code` ·
`keepDecimalPlaces` · `min`/`max` · `allowed_edit_modes` (nhập tay / quét mã) · `back_field_name`
(trường ngược của liên kết hai chiều).

**5 loại view** tạo được qua API: `grid` · `kanban` · `gallery` · `gantt` · `form`.

**Phân quyền nâng cao — đây là phần quan trọng nhất.** `POST /bitable/v1/apps/:app_token/roles`:

```
role_name,
table_roles[]: {
  table_perm,                      // quyền trên bảng
  rec_rule: {                      // LUẬT MỨC DÒNG
    conditions[]: { field_name, operator: is|isNot|contains|doesNotContain|isEmpty|isNotEmpty,
                    value[] },
    conjunction: and|or,
    other_perm                     // quyền với dòng KHÔNG khớp luật
  },
  field_perm: Record<string, number>,   // QUYỀN TỪNG CỘT
  allow_add_record, allow_delete_record
},
block_roles[]: { block_id, block_perm }   // quyền trên bảng điều khiển
```

`base/v2` thêm `rec_rule.condition_groups[]` (**nhóm điều kiện lồng nhau**) và các điểm quyền mới
cho sao chép / xuất dữ liệu.

**Tự động hóa**: `app_workflow` và `app_block_workflow` — API chỉ **liệt kê và bật/tắt**
(`PUT .../workflows/:workflow_id` nhận đúng một trường `status`). Luật tự động hóa **dựng trong giao
diện Base**, không dựng được qua API. Lại đúng quy tắc 2.

### 4.2 CloneBase có gì

6 bảng `tbl_` ([0008_tables.sql](../../crates/platform-core/migrations/0008_tables.sql)):
`tbl_tables`([:5](../../crates/platform-core/migrations/0008_tables.sql#L5)) ·
`tbl_members`([:12](../../crates/platform-core/migrations/0008_tables.sql#L12)) ·
`tbl_columns`([:18](../../crates/platform-core/migrations/0008_tables.sql#L18)) ·
`tbl_records`([:26](../../crates/platform-core/migrations/0008_tables.sql#L26)) +
`tbl_record_history` · `tbl_views`([:41](../../crates/platform-core/migrations/0008_tables.sql#L41)) ·
`tbl_forms`([:47](../../crates/platform-core/migrations/0008_tables.sql#L47)).

- **12 loại cột** khai báo ở hằng `TYPES` ([tables_svc.rs:18](../../crates/platform-web/src/tables_svc.rs#L18)):
  `text` `longtext` `number` `currency` `date` `select` `multiselect` `checkbox` `user` `file`
  `formula` `link` — **cộng 2 loại chỉ có ở bản Rust** ở `EXTRA_TYPES`
  ([:33](../../crates/platform-web/src/tables_svc.rs#L33)): `lookup` (tra cứu) và `rollup` (tổng hợp).
  **Tổng 14.**
- **3 vai trò** `ROLES` ([:34](../../crates/platform-web/src/tables_svc.rs#L34)): `manager` / `editor` /
  `viewer`, gán cho **người, phòng ban hoặc vai trò** qua `tbl_members(kind, ref_id, role)`.
- **4 chế độ view**: `grid` / `kanban` / `calendar` / `gallery`
  ([tables_http.rs:1314](../../crates/platform-web/src/tables_http.rs#L1314)).
- **Biểu mẫu công khai** `tbl_forms` có `token`, chỉ cho **9 loại trường** `PUBLIC_FORM_TYPES`
  ([tables_svc.rs:36](../../crates/platform-web/src/tables_svc.rs#L36)).
- **Giới hạn**: `MAX_COLUMNS = 100`, `MAX_RECORDS = 40000`
  ([:37](../../crates/platform-web/src/tables_svc.rs#L37)).
- **Công thức**: 12 hàm (`SUM` `AVG` `MIN` `MAX` `ROUND` `ABS` `CEIL` `FLOOR` `IF` `AND` `OR` `NOT`)
  với **bí danh tiếng Việt** `TONG` / `TRUNGBINH` / `NEU`
  ([tables_formula.rs](../../crates/platform-web/src/tables_formula.rs)).

### 4.3 KHÁC BIỆT THẬT — Base/Bitable

| # | Khác biệt | Lark | CloneBase |
|---|---|---|---|
| 1 | **Phân quyền mức DÒNG theo giá trị trường** | `rec_rule.conditions[]` + `other_perm`; `base/v2` thêm `condition_groups[]` lồng nhau | **Không có.** Phân quyền dừng ở mức **bảng**: `tbl_members(table_id, kind, ref_id, role)` ([0008_tables.sql:12](../../crates/platform-core/migrations/0008_tables.sql#L12)) |
| 2 | **Phân quyền mức CỘT** | `field_perm: Record<string, number>` | Chỉ có `tbl_columns.hidden` — **ẩn với tất cả**, không ẩn theo người ([:18](../../crates/platform-core/migrations/0008_tables.sql#L18)) |
| 3 | Số loại trường | **24** | **14** ([tables_svc.rs:18](../../crates/platform-web/src/tables_svc.rs#L18) + [:33](../../crates/platform-web/src/tables_svc.rs#L33)) |
| 4 | **Liên kết hai chiều** | `DuplexLink` + `back_field_name` (tự tạo trường ngược ở bảng kia) | Chỉ `link` một chiều |
| 5 | **Mã vạch, đánh giá sao, vị trí, nhóm chat, số tăng tự động** | `Barcode` + `allowed_edit_modes.scan`, `Rating.symbol`, `Location.input_type`, `GroupChat`, `AutoNumber` + `auto_serial` | Không có loại nào trong số này |
| 6 | **Bảng điều khiển gắn trong cùng một Base** | `app_dashboard` + sao chép bảng điều khiển; `block_roles` phân quyền riêng cho nó | Bảng điều khiển ở phân hệ `dashboard` **tách rời**, không gắn vào bảng dữ liệu |
| 7 | **View Gantt** | `view_type: "gantt"` | Không có |
| 8 | **View Lịch** | **Không có trong enum tạo view của API** | **Có**: `calendar` ([tables_http.rs:1314](../../crates/platform-web/src/tables_http.rs#L1314)) |
| 9 | **Nhóm trường** | `app_table_field_group` | Không có |
| 10 | **Biểu mẫu là một VIEW của bảng, sửa được từng trường** | `view_type: "form"` + `app_table_form` + `app_table_form_field` (PATCH từng trường) | `tbl_forms.fields` là **một khối JSON**, sửa cả cụm ([0008_tables.sql:47](../../crates/platform-core/migrations/0008_tables.sql#L47)) |
| 11 | **Sao chép cả Base** | `POST /apps/:app_token/copy` | Không có |
| 12 | Quy mô | Tài liệu Lark: **tối đa 100 bảng + bảng điều khiển trong một Base** (không thấy trần số dòng trong tài liệu đã đọc) | **100 cột / bảng, 40.000 dòng / bảng** ([tables_svc.rs:37](../../crates/platform-web/src/tables_svc.rs#L37)) |
| 13 | **Công thức** | `formula_expression` tự do (bộ hàm đầy đủ của Base, chưa đo được số hàm) | **12 hàm**, có bí danh tiếng Việt ([tables_formula.rs](../../crates/platform-web/src/tables_formula.rs)) |
| 14 | **Lịch sử sửa bản ghi** | Không thấy endpoint nào | `tbl_record_history` ghi `changes` từng lần ([0008_tables.sql:36](../../crates/platform-core/migrations/0008_tables.sql#L36)) |

---

## 5. Lark OKR ↔ CloneBase `goals`

### 5.1 Lark có gì

**37 endpoint**, chia hai thế hệ: `okr/v1` (chu kỳ, bản ghi tiến độ, đánh giá, ảnh) và **`okr/v2`**
(mục tiêu, kết quả then chốt, căn chỉnh, chỉ số, trọng số, thứ tự, phân loại).

Khác hẳn Base Goal — nơi API **không có một endpoint sửa/xóa nào** — OKR của Lark hở **CRUD đủ**:
`POST`/`PATCH`/`DELETE` cho `objectives`, `key_results`, `alignments`, `PATCH` cho `indicators`.

| Khái niệm | Khai báo |
|---|---|
| **Chu kỳ** | `GET /okr/v1/periods`, `POST /okr/v1/periods` nhận đúng **`{ period_rule_id, start_month }`** — chu kỳ **sinh ra từ một QUY TẮC**, không đặt tay. `GET /okr/v1/period_rules` trả `{ period_rule_id, type, length, first_month }` |
| **Mục tiêu** | `content` + `notes` là **văn bản có định dạng** (`blocks[]` gồm `paragraph` / `gallery`, có `list_type` number/bullet/checkBox/checkedBox/indent, `bold`, `strike_through`, màu nền, màu chữ, `docs_link`, `mention`), cùng `weight`, `deadline`, `score`, `category_id` |
| **Kết quả then chốt** | Cùng cấu trúc văn bản có định dạng + `deadline` + `score` |
| **Căn chỉnh** | **Thực thể riêng có id riêng**: `POST`/`GET`/`DELETE /okr/v2/objectives/:id/alignments`, `GET /okr/v2/alignments/:alignment_id` |
| **Chỉ số** | **Thực thể riêng**, gắn vào mục tiêu **hoặc** kết quả then chốt (`entity_type` + `entity_id`): `start_value`, `target_value`, `current_value`, `unit { unit_type, unit_value }`, `indicator_status`, `status_calculate_type`, `current_value_calculate_type` |
| **Trọng số và thứ tự** | `PUT /cycles/:id/objectives_weight`, `/objectives_position`, `/objectives/:id/key_results_weight`, `/key_results_position` — **đặt hàng loạt** |
| **Tiến độ** | `progress_records` CRUD đủ, nội dung cũng là văn bản có định dạng kèm ảnh |
| **Phân loại** | `GET /okr/v2/categories` |

### 5.2 CloneBase có gì

Đã đo kỹ trong [`DOI-CHIEU-GOAL.md`](DOI-CHIEU-GOAL.md). Tóm phần cần cho đối chiếu này:
`gl_periods`([0012_goals.sql:8](../../crates/platform-core/migrations/0012_goals.sql#L8)) ·
`gl_goals`([:14](../../crates/platform-core/migrations/0012_goals.sql#L14)) ·
`gl_key_results`([:26](../../crates/platform-core/migrations/0012_goals.sql#L26)) · `gl_kr_tasks` ·
`gl_checkins`([:39](../../crates/platform-core/migrations/0012_goals.sql#L39)) + `gl_checkin_values` ·
`gl_goal_viewers`([:52](../../crates/platform-core/migrations/0012_goals.sql#L52)) ·
`gl_goal_reviews`([:55](../../crates/platform-core/migrations/0012_goals.sql#L55)).

### 5.3 KHÁC BIỆT THẬT — OKR

| # | Khác biệt | Lark | CloneBase |
|---|---|---|---|
| 1 | **Căn chỉnh là quan hệ nhiều–nhiều có id riêng** | `alignments` là tài nguyên riêng, gỡ từng liên kết | **Một** `parent_id` duy nhất ([0012_goals.sql:14](../../crates/platform-core/migrations/0012_goals.sql#L14)). **Giống hệt khác biệt với Base Goal** — xem dòng 13 của `DOI-CHIEU-GOAL.md`. Đây là **khoảng cách chung với cả hai sản phẩm**, không phải chuyện riêng của Base |
| 2 | **Chỉ số là thực thể riêng, gắn được vào mục tiêu lẫn KR** | `entity_type` + `entity_id`, có `unit_type` và hai kiểu tự tính | Số liệu **nằm trong** `gl_key_results` (`kind`, `start_value`, `target_value`, `current_value`, `unit`) — **không gắn được chỉ số vào mục tiêu**, chỉ vào KR ([:26](../../crates/platform-core/migrations/0012_goals.sql#L26)) |
| 3 | **Nội dung mục tiêu, KR, tiến độ là văn bản có định dạng kèm ảnh và @nhắc người** | `blocks[]` paragraph/gallery, danh sách, màu, liên kết tài liệu, `mention` | `title TEXT` + `description TEXT`; check-in chỉ có `note` ([:14](../../crates/platform-core/migrations/0012_goals.sql#L14), [:39](../../crates/platform-core/migrations/0012_goals.sql#L39)) |
| 4 | **Chu kỳ sinh từ quy tắc** | `period_rules { type, length, first_month }` → `POST /periods { period_rule_id, start_month }` | `gl_periods` đặt tay (tên + khoảng ngày) ([:8](../../crates/platform-core/migrations/0012_goals.sql#L8)) |
| 5 | **Đặt trọng số và thứ tự hàng loạt** | 4 endpoint `PUT .../objectives_weight`, `_position`, `key_results_weight`, `_position` | `weight` và `sort_order` sửa từng bản ghi |
| 6 | **Phân loại mục tiêu** | `GET /okr/v2/categories` | Không có |
| 7 | **Hạn chót cho từng mục tiêu và từng KR** | `deadline` ở cả hai | Chỉ KR có `due_date`; mục tiêu **không có hạn riêng** ([:26](../../crates/platform-core/migrations/0012_goals.sql#L26)) |
| 8 | **Nhắc check-in định kỳ** | Không có trong API | `checkin_freq` + `reminded_at` ([:14](../../crates/platform-core/migrations/0012_goals.sql#L14)) |
| 9 | **Khóa cây mục tiêu theo chu kỳ** | Không có trong API | `gl_periods.tree_locked` ([:48](../../crates/platform-core/migrations/0012_goals.sql#L48)) |
| 10 | **KR tự tính theo công việc liên kết** | Không có | `auto_tasks` + `gl_kr_tasks` ([:30](../../crates/platform-core/migrations/0012_goals.sql#L30), [:35](../../crates/platform-core/migrations/0012_goals.sql#L35)) |
| 11 | **Check-in hộ** | Không có | `gl_checkins.on_behalf_of` ([:51](../../crates/platform-core/migrations/0012_goals.sql#L51)) |
| 12 | **Chia sẻ riêng từng mục tiêu cho người cụ thể** | Không có trong API | `gl_goal_viewers` ([:52](../../crates/platform-core/migrations/0012_goals.sql#L52)) |

**Một điều đáng ghi riêng:** Base Goal có **thư viện chỉ số (metric) toàn công ty** với mã, nhóm,
hướng đi, công thức, trọng số toàn cục — Lark OKR **không có thứ đó**. Lark đặt chỉ số ở **từng
mục tiêu / từng KR**, y như CloneBase. Vậy ở điểm này **CloneBase gần Lark hơn gần Base**, và
khoảng thiếu mà `DOI-CHIEU-GOAL.md` dòng 1 ghi ("không có bảng metric nào") **không phải là khoảng
thiếu so với Lark**.

---

## 6. Lark là CÁI KHUÔN hay SẢN PHẨM DỰNG SẴN? — Trả lời

`KET-LUAN-BASE-LA-CAI-KHUON.md` chốt rằng **Base là cái khuôn xuyên suốt**: khách tự thêm trường,
tự viết công thức, tự kéo thả quy trình. Câu hỏi để mở là Lark nghiêng về phía nào.

**Trả lời: Lark KHÔNG nghiêng về phía nào. Lark CHIA ĐÔI, và chia theo một đường rất rõ.**

### 6.1 Bằng chứng — nửa "khuôn"

| Ứng dụng | Bằng chứng khuôn |
|---|---|
| **Base / Bitable** | 24 loại trường, `formula_expression`, vai trò tự định nghĩa với luật mức dòng + quyền từng cột, 5 loại view, biểu mẫu, bảng điều khiển, tự động hóa. **Khuôn thuần túy** — y hệt Base.vn |
| **Approval** | `form.form_content` (23 widget, có `formula`) + `node_list[]` + `config.can_update_form/process`. **Khuôn dựng quy trình** |
| **apaas** — **49 endpoint** | Lark bán hẳn **một nền tảng low-code riêng**. Đây là bằng chứng nặng nhất: khi khách cần dựng ứng dụng mới, Lark **không mở rộng khuôn của app sẵn có**, mà bán cho họ **một khuôn khác** |
| **external_approval / external_instance / external_task** | Khách nối hệ thống của mình vào, Lark chỉ làm vỏ |

### 6.2 Bằng chứng — nửa "dựng sẵn"

| Ứng dụng | Bằng chứng dựng sẵn |
|---|---|
| **Attendance** | **Không có một công cụ dựng nào.** Không trường tùy chỉnh, không công thức, không kéo thả. Chỉ có **khoảng 60 trường cấu hình cố định** mang nghiệp vụ rất sâu: chống chấm hộ, nhận diện khuôn mặt có yêu cầu cử động, 5 ngưỡng phút cho từng loại vắng. Khách **không thể thêm một quy tắc mới** — chỉ bật/tắt quy tắc Lark đã nghĩ sẵn |
| **OKR** | Mô hình cứng: chu kỳ → mục tiêu → KR → chỉ số → căn chỉnh. **Không có trường tùy chỉnh, không có công thức.** Chu kỳ còn phải **sinh từ quy tắc có sẵn** |
| **corehr (269 endpoint), hire (182: `v1`=179, `v2`=3), performance (21), payroll (12), compensation (21)** | Toàn bộ bộ HR là sản phẩm dựng sẵn, đo bằng số lượng endpoint nghiệp vụ chứ không bằng công cụ dựng |
| **Nhóm widget nghiệp vụ của Approval** | `leaveGroupV2`, `workGroup`, `tripGroup`, `outGroup`, `shiftGroupV2`, `remedyGroup` — **có sẵn ngữ nghĩa**: loại phép lấy từ hậu đài quản lý phép, số ngày tự tính, quy tắc làm thêm tự nối. Lark **tự ghi rõ là 9 widget này KHÔNG dựng được qua API**, phải vào hậu đài. Tức chúng là **sản phẩm, không phải khuôn** |

### 6.3 Đường chia nằm ở đâu

> **Lark dựng sẵn ở chỗ nghiệp vụ GIỐNG NHAU với mọi khách (chấm công, lương, OKR, nhân sự), và làm
> khuôn ở chỗ HÌNH DẠNG DỮ LIỆU KHÁC NHAU giữa các khách (Base, biểu mẫu duyệt, aPaaS).**

Đây là câu trả lời thực sự hữu ích cho mục tiêu "cái bàn đa năng bán được cho cơ quan khác":

1. **CloneBase không sai hướng.** Có sẵn cột đúng nghiệp vụ cơ quan là **chính xác cách Lark làm**
   với Attendance và CoreHR. Lark là sản phẩm lớn hơn Base rất nhiều mà vẫn chọn như vậy.
2. **Nhưng CloneBase đang dựng sẵn ở chỗ đáng lẽ phải làm khuôn.** Chỗ nào mà cơ quan A và cơ quan B
   **chắc chắn khác nhau** thì phải là khuôn. Cụ thể:
   - `tables` **đã là** khuôn (14 loại cột, công thức, biểu mẫu) — tốt, nhưng **thiếu phân quyền mức
     dòng và mức cột**, là thứ khiến một bảng dùng chung cho nhiều phòng trở nên bất khả thi.
   - `requests` **đã là** khuôn (15 loại trường, 8 loại người duyệt, rẽ nhánh) — mạnh, **mạnh hơn API
     của Lark ở chỗ rẽ nhánh**.
   - `citizen`, `gpmb`, `ipm`, `docs` thì **đúng là phải dựng sẵn** — luật giống nhau cho mọi cơ quan.
   - Danh mục địa bàn, cơ cấu phòng ban, tên chức danh thì **phải là khuôn** — cơ quan nào cũng khác.
3. **Thứ Lark có mà CloneBase chưa có một chút nào, và nó chặn việc bán:** `i18n_resources` 16 ngôn
   ngữ ở **tầng dữ liệu**. CloneBase cắm cứng tiếng Việt vào hằng số. Bán trong nước thì không sao;
   bán ra ngoài thì phải viết lại tầng nhãn.

---

## 7. Nhiều tổ chức / phân quyền tổ chức — Lark làm thế nào?

Đây là câu hỏi quan trọng nhất với hướng đa đơn vị. `QUYET-DINH-DA-DON-VI.md` đã chốt mô hình của
HCTH thành bốn yêu cầu Y1–Y4. Dưới đây là **Lark trả lời từng yêu cầu**.

### 7.1 Lark có khái niệm nhiều tổ chức — nhưng KHÔNG phải cái HCTH muốn

Lark có **tenant**. `GET /open-apis/tenant/v2/tenant/query` trả thông tin tổ chức hiện tại; mọi
`tenant_access_token` ràng vào **một** tenant. **Một tenant = một tổ chức, dữ liệu tách hoàn toàn.**

Nối hai tổ chức thì dùng **Trusted Party** (`trust_party/v1`, 5 endpoint):

```
GET /trust_party/v1/collaboration_tenants
GET /trust_party/v1/collaboration_tenants/:target_tenant_key
GET /trust_party/v1/collaboration_tenants/:target_tenant_key/visible_organization
GET .../collaboration_departments/:target_department_id
GET .../collaboration_users/:target_user_id
```

và **luật cộng tác** (`directory/v1/collaboration_rules`, CRUD đủ):

```
{ rule_id, subjects: { open_user_ids, open_department_ids, open_group_ids },
           objects:  { open_user_ids, open_department_ids, open_group_ids } }
```

tức: **ai bên tôi** được thấy **ai bên họ**, theo cả người, phòng ban và nhóm.

**Ba tính chất quyết định** (nguồn:
[Admin | Establish a trusted party relationship](https://larksuite.com/hc/en-US/articles/360048488363-admin-establish-a-trusted-party-relationship)):

1. Quan hệ là **một–một và ngang hàng**. Một tổ chức có nhiều đối tác tin cậy, nhưng **không có cây,
   không có tổ chức mẹ**.
2. **Không có admin tổng.** Mỗi tenant có *primary administrator* riêng (người lập tổ chức). Lark
   **không có bất kỳ vai trò nào đứng trên nhiều tenant**. Muốn quản 10 cơ quan trên Lark thì có
   **10 bảng điều khiển rời nhau**.
3. Thiết lập bằng **mã QR**, cần gói **Pro hoặc Enterprise** và còn hạn ngạch đối tác. Hai tổ chức
   gói Starter/Basic **không nối được với nhau**. Gỡ quan hệ: *Details → ⋯ → Remove Trust*.

→ **Y1 (admin tổng) và Y2 (admin tổng phân cấp tạo admin cơ quan): Lark KHÔNG CÓ, ở mức giữa các
tenant.** Nếu CloneBase dựng được Y1–Y2 thì đó là thứ **Lark không bán**.

### 7.2 Trong MỘT tenant, Lark làm đúng mô hình HCTH mô tả

Nguồn: [Admin | Add administrators and create administrator
roles](https://larksuite.com/hc/en-US/articles/360043595213-admin-add-administrators-and-create-administrator-roles).

| Cơ chế Lark | Nội dung |
|---|---|
| **Primary administrator** | Người lập tổ chức + những ai được thêm vào vai trò này. Có **mọi quyền**, và là người duy nhất định nghĩa vai trò quản trị khác |
| **Administrator role** | Vai trò quản trị tự đặt tên ("HR admin", "IT admin"), gán **tập quyền** và **tập người** |
| **Parent administrator role** | **Vai trò con chỉ có quyền bằng hoặc ít hơn vai trò cha.** Để trống thì thành vai trò gốc độc lập |
| **Allow to assign permissions to sub-administrator roles** | Công tắc cho phép vai trò này **tự tạo vai trò con** và chia bớt quyền của mình xuống |
| **Management scope** | Với từng nhóm quyền, chọn **phạm vi quản lý**: *Member and department* (phòng ban nào) · *Meeting room* (phòng nào) · *User group* (nhóm nào) · *Application* (ứng dụng nào) |
| Trần số vai trò theo gói | Starter **1** · Basic **30** · Pro **30** · Enterprise **300** |

Và **phạm vi dùng ứng dụng** là một cơ chế **tách riêng**
([Configure the app availability](https://open.larksuite.com/document/home/introduction-to-scope-and-authorization/availability)):

- `All Members` hoặc `Part of Members` (chọn phòng ban / nhóm / cá nhân).
- **Có cả danh sách cho phép và danh sách chặn**; **chặn thắng cho phép**; **chủ sở hữu ứng dụng luôn
  dùng được** dù bị chặn.
- `Allow members to request app access` — người ngoài phạm vi **xin quyền dùng**.
- **Và điều quan trọng nhất:** *phạm vi dùng ứng dụng* **khác** *phạm vi dữ liệu ứng dụng được đọc*.
  Tài liệu Lark nêu thẳng tình huống: ứng dụng tài chính chỉ **phòng Tài chính dùng được**, nhưng
  **đọc dữ liệu toàn công ty** — hai thứ cấu hình riêng.

### 7.3 Đối chiếu bốn yêu cầu Y1–Y4

| | Yêu cầu HCTH | Lark làm thế nào | CloneBase hiện có |
|---|---|---|---|
| **Y1** | Admin tổng cho cả hệ thống | **Giữa các tenant: KHÔNG CÓ.** Trong một tenant: *primary administrator* | Admin **phẳng một cấp** — có vai trò mã `admin` là xong ([admin.rs:454](../../crates/platform-web/src/admin.rs#L454)) |
| **Y2** | Admin tổng phân cấp, mỗi cơ quan một admin | **Giữa các tenant: KHÔNG CÓ.** Trong một tenant: *administrator role* + *parent role* + *management scope = phòng ban* | Vai trò **đã cấu hình được** (`POST/PUT/DELETE /api/admin/roles`), **chưa có phạm vi cơ quan** |
| **Y3** | Admin tổng quyết cơ quan được dùng ứng dụng nào | **App availability**: cho phép/chặn theo phòng ban, nhóm, cá nhân; chặn thắng cho phép | **0 kết quả** cho `modules.enabled` / `app_enabled` / `enabled_modules` (đã kiểm, `QUYET-DINH-DA-DON-VI.md`) |
| **Y4** | Admin cơ quan có mọi quyền trong dữ liệu mình, **không thấy cơ quan khác** | **Chọn "cách B"**: một tenant chung, cách ly bằng *management scope* trong mã. Muốn cách ly thật thì **phải mua nhiều tenant**, và khi đó mất Y1–Y3 | Đã **chốt "cách C"** (mỗi cơ quan một CSDL) đúng vì lý do Lark cũng không giải quyết được |

### 7.4 Bốn điều rút ra, dùng được ngay

1. **Không sản phẩm nào trên thị trường bán đúng thứ HCTH muốn.** Lark cho *cách B* bên trong một
   tenant, cho *cách C* bằng nhiều tenant, và **không cho cả hai cùng lúc**. Mặt phẳng điều khiển mà
   `QUYET-DINH-DA-DON-VI.md` đề ra chính là chỗ CloneBase đi xa hơn Lark. Nói với cơ quan khác được.
2. **Tách "được dùng ứng dụng nào" khỏi "ứng dụng đọc được dữ liệu nào".** Lark tách hai thứ này và
   nói rõ vì sao. Bước 1–2 trong thứ tự làm của `QUYET-DINH-DA-DON-VI.md` (sổ đăng ký ứng dụng + quyền
   dùng ứng dụng) nên **tách đôi ngay từ đầu**, đừng gộp.
3. **Cây vai trò quản trị (vai trò con ⊆ vai trò cha) là mẫu đã được chứng minh.** Y2 không cần nghĩ
   mới: làm đúng `parent_role_id` + công tắc "được chia quyền xuống" + `management_scope`. CloneBase
   **đã có** API vai trò, chỉ thiếu hai trường đó.
4. **Danh sách CHẶN, và chặn thắng cho phép.** Lark có cả hai chiều vì thực tế cần: một người thuộc
   phòng được dùng nhưng cá nhân đó thì không. Thiết kế quyền dùng ứng dụng của CloneBase nên có
   **cả hai danh sách từ đầu**, thêm sau sẽ phải sửa mọi chỗ gọi.

---

## 8. Tôi tưởng là thiếu, kiểm lại thì KHÔNG

### 8.1 "CloneBase `tables` không có tra cứu / tổng hợp" — SAI

Đọc hằng `TYPES` ([tables_svc.rs:18](../../crates/platform-web/src/tables_svc.rs#L18)) thấy 12 loại,
không có `lookup` cũng không có `rollup`, và Lark Bitable thì có cả hai. Gần như viết vào bảng khác
biệt.

**Đọc tiếp đúng một dòng nữa** ([:33](../../crates/platform-web/src/tables_svc.rs#L33)):

```rust
/// Kiểu chỉ có ở bản Rust: không đưa vào `TYPES` để `/api/tables/meta` giữ nguyên dạng của Node.
const EXTRA_TYPES: &[(&str, &str)] = &[("lookup", "Tra cứu"), ("rollup", "Tổng hợp")];
```

Hai loại **có**, cố tình để ngoài `TYPES` cho khớp dạng dữ liệu của bản Node. `type_label` đọc từ
`TYPES.iter().chain(EXTRA_TYPES)`.

→ **Bài học mới, họ hàng với bẫy grep:** một hằng số **không phải** là toàn bộ khai báo. Phải xem
hằng đó được **dùng với cái gì** (`chain`, `concat`, `extend`) rồi mới đếm.

### 8.2 "Lark Approval không rẽ nhánh điều kiện được" — SAI, và suýt đảo ngược kết luận

Trang *Create an approval definition* ghi thẳng: *"The API method does not support setting conditional
branches"*. Tôi đã định viết "CloneBase hơn Lark ở chỗ có rẽ nhánh". **Câu tiếp theo của chính tài
liệu đó**: *"If you need to set conditional branches, please go to Approval Admin to create the
approval definition."*

→ Rẽ nhánh **có trong sản phẩm**, chỉ không hở ra API. Đúng **quy tắc 2**. Khác biệt thật đã sửa
thành: *"CÓ qua API"* so với *"chỉ làm ở hậu đài"* (dòng 9 mục 2.3) — là khác biệt về **chỗ dựng**,
không phải về **có hay không**.

### 8.3 "Lark Base không có phân quyền mức dòng" — SAI

`bitable/v1` `app_role` có `rec_rule.conditions[]`, đã thấy. Nhưng tôi định ghi "chỉ lọc đơn giản,
không nhóm điều kiện" vì `v1` thật sự chỉ có `conditions[] + conjunction`.

**Đọc tiếp `base.ts`** (`base/v2`, phân quyền nâng cao 2.0): có thêm `rec_rule.condition_groups[]`
với `condition_type` — **nhóm điều kiện lồng nhau**. Và chú thích của chính SDK nói rõ v2 bổ sung
*"更精细的行级别权限控制"* (kiểm soát quyền mức dòng tinh hơn) cùng điểm quyền sao chép/xuất dữ liệu.

→ **Hai thế hệ API cùng tồn tại.** Đo một thế hệ rồi kết luận là sai. Phải tìm xem có `v2` không.

### 8.4 "CloneBase không có quyền trường theo bước duyệt như `privilege_field`" — ĐÚNG MỘT NỬA

Định ghi "không có gì tương ứng". Nhưng `approver_step`
([requests/fields.rs:1027](../../crates/platform-web/src/requests/fields.rs#L1027)) gán **một trường
cho một bước duyệt cụ thể** — người duyệt ở bước đó điền trường đó. Đó **chính là** nửa `writable`
của `privilege_field`, và `cond_uses_approver_fields`
([flow.rs:541](../../crates/platform-web/src/requests/flow.rs#L541)) còn lan truyền qua công thức.

→ Khác biệt thu hẹp từ "không có" xuống **"có `writable`, thiếu `readable`"**. Đã sửa thành dòng 1
mục 2.3. Thiếu thật là **giấu trường khỏi một người duyệt**, không phải toàn bộ cơ chế.

### 8.5 "Lark bản quốc tế không có OKR" — SAI

Trung tâm trợ giúp của Lark liệt kê đúng **12 mảng** trong *Using Lark*, **không có OKR**. Tôi định
ghi "OKR chỉ có ở Feishu bản Trung Quốc".

SDK có **37 endpoint `okr/v1` + `okr/v2`**, thanh điều hướng tài liệu Open Platform cũng có mục
**OKR**. Nó tồn tại — nó chỉ **không nằm trong gói lõi**.

→ **Quy tắc 2 chạy ngược:** cũng như API mỏng không có nghĩa sản phẩm mỏng, **tài liệu người dùng
thiếu không có nghĩa tính năng thiếu**. Mỗi tài liệu phục vụ một gói bán hàng khác nhau.

### 8.6 "Trang `server-api-list` liệt kê hết API" — SAI, và đây là quy tắc 5 lần thứ hai

`get_page_text` trang *Server API list* trả về nhóm **Contacts** rồi dừng ở `PUT .../departments/:id`.
Nếu đếm từ lát cắt đó thì "Lark có khoảng 30 API". Thực tế: **1.454 endpoint chỉ riêng 30/59 nhóm đã tải trong phiên này**, chỉ `corehr` đã 269 — toàn bộ còn lớn hơn.
Thanh điều hướng còn tệ hơn: bấm mở nhóm *Attendance* thì nhóm *Approval* **biến khỏi DOM**.

→ Chữa bằng cách **đổi nguồn**, không phải cuộn thêm: đọc **SDK**, là tệp tĩnh, đếm được, và là
**khai báo** chứ không phải trang dựng động.

---

## 9. CHƯA ĐO — nói thật phạm vi

> **CẬP NHẬT 29/12/2026:** ba nhóm đứng đầu bảng này — `corehr`, `apaas`, `performance` — **đã đo**.
> Kết quả **sửa mục 6.2** của chính tài liệu này: `corehr` không thuần dựng sẵn mà **có lớp trường tùy
> chỉnh** (`custom_field` 716 lần, `custom_api_name` 238, `custom_orgs` CRUD đủ), nhưng **`formula` 0 lần**.
> Và cả ba nhóm cùng cho một kết luận: **API của Lark phơi DỮ LIỆU của khuôn, không phơi việc DỰNG
> khuôn** — không một endpoint nào tạo object, trường hay mẫu. Xem
> [BANG-DOI-CHIEU-CUOI.md](BANG-DOI-CHIEU-CUOI.md) §1.


| Chưa đo | Vì sao quan trọng |
|---|---|
| ~~**corehr — 269 endpoint**~~ **ĐÃ ĐO 29/12** | Nhóm lớn nhất của Lark, đối ứng `hrm`. **Chưa mở một trường nào.** Đây là khoảng trống lớn nhất của tài liệu này |
| **hire — 182 endpoint** (179 ở `v1` + 3 ở `v2`) | Đối ứng `recruit` |
| **im — 74 endpoint** | Đối ứng `chat` |
| **vc — 113 endpoint**, **mail — 107** | `meetings`, và CloneBase không có hộp thư |
| **task — 80 endpoint** | Đối ứng `tasks` |
| **drive — 64**, **docx — 19**, **sheets — 27**, **wiki — 16** | Đối ứng `drive` / `docs` |
| ~~**apaas — 49 endpoint**~~ **ĐÃ ĐO 29/12** | Chỉ đếm, chưa đọc trường. Mà đây là **bằng chứng khuôn nặng nhất** ở mục 6 — cần đo kỹ nếu muốn kết luận chắc hơn |
| ~~**performance — 21**~~ **ĐÃ ĐO 29/12** | Đối ứng `kpi`, phân hệ HCTH quan tâm nhất sau `DOI-CHIEU-KPI` |
| **Số hàm công thức của Lark Base** | Base.vn có **300 hàm** (đã đo). Lark Base chắc chắn cũng có bộ lớn nhưng **API chỉ hở `formula_expression` là chuỗi** — phải đọc tài liệu người dùng, chưa làm |
| **Giao diện Approval Admin, Base editor, Admin Console** | **Không có tài khoản Lark.** Mọi kết luận về "dựng ở hậu đài" trong tài liệu này là **đọc từ tài liệu**, không phải nhìn thấy |
| **`timeoff` của CloneBase ↔ Leave Management của Lark** | Mục 3.3 dòng 13 để treo vì chưa đo `timeoff` |
| **Hạn mức, giá, gói** | Chỉ biết: API chia **Unlimited / Basic / Advanced** (Advanced phải mua gói hạn ngạch riêng); vai trò quản trị trần 1/30/30/300 theo gói; Trusted Party cần Pro trở lên. **Chưa đo giá** |
| **Sự kiện (event) của Lark** | Mỗi nhóm API có bộ sự kiện riêng (Approval có 9). CloneBase có `const EVENTS` + `schedule::EVENTS` và `const ACTIONS` 8 hành động trong `automation.rs` — **tệp này đang được phiên khác sửa**, nên không dẫn số dòng và không đối chiếu số lượng trong phiên này |
| **Tài liệu `platform-rust/docs/lark/` (58 tệp)** | Chỉ xác nhận là **thiết kế giao diện**, không đọc nội dung. Lane của phiên khác |

---

## 10. Việc tiếp

1. **Đo `corehr`** — 269 endpoint, đối ứng `hrm`. Việc lớn nhất còn lại. Dùng đúng cách của phiên này:
   tải `code-gen/projects/corehr.ts` rồi đọc khai báo, đừng đọc trang web.
2. **Đo `apaas`** để chốt chắc kết luận mục 6.
3. **Phân quyền mức dòng và mức cột cho `tables`** (mục 4.3 dòng 1–2). Đây là khoảng cách **chặn việc
   dùng chung một bảng cho nhiều phòng**, và nó cũng là tiền đề cho đa đơn vị.
4. **Thêm `parent_role_id` + `management_scope` vào API vai trò** (mục 7.4 điều 3) — Y2 của
   `QUYET-DINH-DA-DON-VI.md`, có mẫu sẵn của Lark.
5. **Sổ đăng ký ứng dụng tách đôi**: *ai được dùng* và *đọc được dữ liệu nào* là hai bảng khác nhau,
   kèm **cả danh sách cho phép và danh sách chặn** (mục 7.4 điều 2 và 4).
6. **Tầng nhãn đa ngôn ngữ** — nếu có ý bán ra ngoài nước. Hiện nhãn cắm cứng trong hằng số Rust.

---

## Phụ lục — cách lấy lại số liệu

Danh sách endpoint trong tài liệu này lấy từ khai báo của SDK chính thức, không phải từ trang web:

```
# danh sách nhóm API (business domain)
curl https://api.github.com/repos/larksuite/oapi-sdk-python/contents/lark_oapi/api

# khai báo endpoint của một nhóm
curl -o approval.ts https://raw.githubusercontent.com/larksuite/node-sdk/main/code-gen/projects/approval.ts
# rồi khớp cặp (đường dẫn, phương thức):  ${this.domain}/open-apis/...`  ...  method: "POST"
```

Số endpoint đếm theo **cặp (phương thức, đường dẫn) duy nhất**, nên một nhóm có cả `v1` và `v2`
(ví dụ `okr`) được đếm gộp, và các biến thể `listWithIterator` của cùng một đường dẫn chỉ đếm một lần.
