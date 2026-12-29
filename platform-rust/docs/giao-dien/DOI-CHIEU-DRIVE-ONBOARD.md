# Đối chiếu Tài liệu + Hội nhập (Base Drive · Base Onboard) ↔ CloneBase `drive` · `onboarding`

> **Nguồn:** 6 bài Base Drive + 15 bài Base Onboard (skill `base-assistant`,
> `references/modules/base-drive.md`, `base-onboard.md`) + mã CloneBase (migration `drive_*`,
> `ob_*`; `drive.rs`, `drive_sign.rs`, `drive/{export,overview}.rs`, `onboarding.rs`, `hrm.rs`).
>
> Hai phân hệ **cuối cùng của nhóm "loại 1"** (Base có, ta cũng có). Đo chung vì cả hai đều nhỏ.

---

## Phần I — Drive

### 1. Base Drive chỉ có 6 bài, và đó là sự thật về sản phẩm

Sáu bài, hết: tạo Drive · sửa/xoá Drive · tạo thư mục · chuyển tài liệu vào thư mục ·
tải tài liệu lên và đổi tên · phân quyền truy cập/upload.

**Đây là phân hệ MỎNG THỨ HAI của Base đã gặp**, sau Base Table (7 bài). Và khác với Office hay HRM
— nơi API mỏng mà sản phẩm dày — ở đây **cả hai nguồn đều nói mỏng**. Base Drive là kho tệp có thư
mục và phân quyền, không hơn.

### 2. CloneBase `drive` — 10 bảng, dày hơn hẳn

| Bảng | Nội dung |
|---|---|
| `drive_folders` | `space: my / dept / org` + `parent_id` (cây thư mục), `owner_id`, `department_id` |
| `drive_files` | tệp |
| `drive_docs` + `drive_doc_versions` | **tài liệu soạn trong hệ thống**, có phiên bản |
| `drive_versions` | phiên bản của tệp tải lên |
| `drive_shares` | **chia sẻ từng mục**: `item_type: folder/file` × `target_type: user/dept` × `permission: view/edit`, `UNIQUE` theo bộ bốn |
| `drive_favorites`, `drive_recent` | người dùng tự sắp xếp |
| `drive_quotas` | **hạn mức dung lượng** |
| `drive_sign_links` | **nối tệp sang trình ký** (`drive_sign.rs`) |

Cộng `drive/export.rs` và route `/api/drive/docs/{id}/export`.

### 3. Khác biệt — Drive

**Base có, ta không:** không mục nào đáng kể. Sáu bài của Base đều có đối ứng.

**Ta có, Base không:**

| # | Chức năng | Bằng chứng |
|---|---|---|
| A | **Ba không gian tách bạch**: của tôi / của phòng / của cơ quan | `drive_folders.space` |
| B | **Tài liệu soạn trong hệ thống, có phiên bản** (không chỉ tệp tải lên) | `drive_docs` + `drive_doc_versions` |
| C | **Phiên bản tệp tải lên** | `drive_versions` |
| D | **Hạn mức dung lượng** | `drive_quotas` |
| E | **Nối thẳng sang trình ký** | `drive_sign_links` + `drive_sign.rs` |
| F | Yêu thích / gần đây | `drive_favorites`, `drive_recent` |
| G | Xuất tài liệu | `drive/export.rs` |
| H | **Bình luận trên tệp** | `core_comments.rs` `NATIVE` có `drive_file` |

### 4. Tôi tưởng là thiếu, kiểm lại thì KHÔNG

`drive_folders` chỉ có `space`, `owner_id`, `department_id` — tôi định viết *"CloneBase chỉ phân
quyền theo KHÔNG GIAN, không phân quyền từng thư mục như Base"*. Đọc tiếp thì **`drive_shares`** cho
chia sẻ **từng thư mục hoặc từng tệp**, cho **người hoặc phòng**, quyền **xem hoặc sửa**. Bài
*"Phân quyền truy cập/ upload file tài liệu"* của Base **có đối ứng đầy đủ**.

Lại là lỗi quen: đọc **một** bảng rồi kết luận, thay vì đọc hết nhóm bảng.

---

## Phần II — Onboard

### 1. Base Onboard có gì (15 bài)

Quy trình onboard tạo được · **trường tùy chỉnh trong quy trình** · **mẫu email trong quy trình** ·
tạo ứng viên onboard · thêm hồ sơ bằng Excel · cập nhật hàng loạt · đổi thời gian onboard ·
thư mời hội nhập để nhân viên mới tự điền · **đồng bộ sang HRM** ·
**chuyển dữ liệu tự động sang Workflow** · in hồ sơ nhân viên · xuất nhân sự onboard ·
cài đặt công ty · phân quyền admin · cơ chế gửi mail thông báo.

### 2. CloneBase `onboarding` có gì

| Bảng | Nội dung |
|---|---|
| `ob_templates` | **`kind: onboard / offboard`** — mẫu quy trình |
| `ob_template_items` | đầu mục của mẫu, **`owner_type: role / user / manager / employee`** |
| `ob_processes` | quy trình đang chạy cho một người |
| `ob_items` | đầu mục thực tế |
| `ob_reminders` | nhắc việc |
| `ob_history` | nhật ký |

Nối sang HRM: `hrm::onboarding_profile_fields()` ([hrm.rs:1497](../../crates/platform-web/src/hrm.rs#L1497))
dựng biểu mẫu từ `USER_FIELDS` + `FIELDS` (bỏ nhóm `employment`).
Nối từ tuyển dụng: `onboarding::start_for_hire` — `recruit` gọi khi chuyển ứng viên trúng tuyển
([recruit/campaign.rs:1836](../../crates/platform-web/src/recruit/campaign.rs#L1836)).

### 3. Khác biệt — Onboard

**Base có, ta không:**

| # | Thiếu | Base | CloneBase |
|---|---|---|---|
| 1 | **Trường tùy chỉnh trong từng quy trình** | *"Thêm trường tùy chỉnh trong quy trình onboard"* | Biểu mẫu lấy từ **bộ trường HRM cố định** (`onboarding_profile_fields`), không tự thêm theo quy trình |
| 2 | **Mẫu email trong quy trình** + gửi thư thông báo | *"Cài đặt mẫu email trong quy trình"*, *"Hệ thống gửi mail thông báo như thế nào"* | `onboarding.rs` **không dùng `email_queue` hay `mail_*`** — không gửi thư |
| 3 | **Thư mời hội nhập để nhân viên mới TỰ ĐIỀN** | *"Hướng dẫn nhân viên mới điền thư mời hội nhập"* | Không có đường cho người ngoài hệ thống điền |
| 4 | **Nhập Excel + cập nhật hàng loạt** | 2 bài | Không thấy route nhập |
| 5 | **In hồ sơ / xuất danh sách** | 2 bài | `docx_template.rs` có sẵn nhưng `onboarding` chưa nối (xem [RA-LAI-DANH-SACH-TA-THIEU.md](RA-LAI-DANH-SACH-TA-THIEU.md) mục 2.2) |
| 6 | **Chuyển dữ liệu tự động sang Workflow** | *"Onboard: Chuyển dữ liệu tự động từ Onboard sang Workflow"* | `onboarding` **có phát sự kiện** nhưng `automation.rs` **không nhận** `onboarding.*` |

**Ta có, Base không:**

| # | Chức năng | Bằng chứng |
|---|---|---|
| A | **Quy trình THÔI VIỆC** (offboard), cùng cơ chế mẫu | `ob_templates.kind` nhận `offboard`; 15 bài Base **chỉ nói onboard** |
| B | **Thử việc có nhắc hạn** | `onboarding.probation`, khoá cấu hình `onboarding.probation_remind_days`, `onboarding.probation.run` ([onboarding.rs:711](../../crates/platform-web/src/onboarding.rs#L711)) |
| C | **Người phụ trách đầu mục theo bốn kiểu**, gồm *quản lý* và *chính nhân viên* | `ob_template_items.owner_type: role / user / manager / employee` |
| D | **Xác nhận đã đọc từng đầu mục** | sự kiện `onboarding.item.ack` |
| E | **Bỏ qua / mở lại đầu mục**, có vết | `onboarding.item.skipped`, `.reopened` + `ob_history` |
| F | **Nhận thẳng từ tuyển dụng** | `start_for_hire`, gọi từ `recruit` |
| G | **Định biên vị trí việc làm** | `hrm_job_positions`, `hrm_job_position_quotas` |

### 4. Tôi tưởng là thiếu, kiểm lại thì KHÔNG — và một bẫy `grep` nhỏ

**4.1 — `grep` bắt nhầm bảng.** Tìm bảng onboarding bằng mẫu `(onboard|ob_)` thì `wf_job_followers`
và `wf_job_tags` **lọt vào**, vì chữ "j‑**ob_**followers" chứa đúng chuỗi `ob_`. Hai bảng đó là của
Quy trình, không phải Hội nhập. Bắt được bằng cách **đọc tên bảng**, không phải tin số đếm.

**4.2 — Ba loại chuỗi trông giống hệt nhau.** `grep "onboarding\.[a-z_.]+"` ra 34 chuỗi. Tôi định
gọi cả 34 là "sự kiện phát ra". Kiểm thì chúng là **ba thứ khác nhau**:
- **Sự kiện thật** — `emit()` ở [onboarding.rs:97](../../crates/platform-web/src/onboarding.rs#L97)
  gọi `st.events.emit`: `onboarding.template.created`, `onboarding.process.created`…
- **Tên hành động nhật ký** — `audit(...)` ở [:1553](../../crates/platform-web/src/onboarding.rs#L1553):
  `onboarding.item.done`.
- **Khoá cấu hình** — `setting_get(...)`: `onboarding.probation_remind_days`.

Gộp ba loại lại thì ra một con số to và một kết luận sai.

---

## 5. Điều rút ra chung

**Nhóm "loại 1" đã phủ xong gần hết** (còn Base Meeting đang do phiên khác đo). Và ở cả hai phân hệ
trong tệp này, hình mẫu lặp lại y như 13 phân hệ trước: **chỗ ta thua Base luôn là phần "khách tự
dựng"** — trường tùy chỉnh theo quy trình, mẫu email tự soạn, nhập Excel. **Chỗ ta hơn luôn là phần
"nghiệp vụ đã có luật"** — thôi việc, thử việc có nhắc hạn, định biên vị trí việc làm, ba không gian
tài liệu, nối trình ký.

Một phát hiện có hệ thống: **ba phân hệ `recruit`, `news`, `onboarding` đều phát sự kiện mà
`automation.rs` không nhận.** Không phải lỗi của từng phân hệ — là một khoảng trống chung, và nên
quyết một lần cho cả ba chứ không vá lẻ.

---

## 6. Việc tiếp (ghi nhận, chưa làm)

- [ ] **Quyết một lần: đưa sự kiện của `recruit`, `news`, `onboarding` vào `automation.rs`** hay
      không. **Không sửa `automation.rs` ở phiên này** — vừa có phiên khác sửa xong (`abc4f47`).
- [ ] **Gửi thư trong quy trình hội nhập** — `email_queue` đã có sẵn (`payroll` dùng), là việc *nối*.
- [ ] **Nối `onboarding` vào `docx_template.rs`** để in hồ sơ — hạ tầng có, 6 phân hệ đã dùng.
- [ ] **Trường tùy chỉnh theo từng quy trình onboard** — việc thật, cần thiết kế.
- [ ] Cân nhắc **thư mời hội nhập để người mới tự điền** — chạm PII, phải xét phân quyền như
      "đơn ứng tuyển công khai" của `recruit`.
