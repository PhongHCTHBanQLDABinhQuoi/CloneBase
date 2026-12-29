# Đối chiếu API HRM: Base ↔ CloneBase

Đo 29/12/2026 từ `documenter.getpostman.com/view/30137628/2sB3HoneRk`.

> ## ⚠️ PHẦN "HAI HỆ LƯƠNG" DƯỚI ĐÂY LÀ SAI — đọc `KET-LUAN-BASE-LA-CAI-KHUON.md`
>
> Base **không** có hệ lương cố định. Base có **thành phần lương dạng công thức**:
> 300 hàm kiểu Excel trên trường tùy chỉnh. Ngạch/bậc/hệ số **dựng được** trên Base.
> Và Base **có** quyết định nhân sự, trái với điều tôi viết ở đây.
>
> Phần đo API bên dưới vẫn đúng **về API**.

## 5 endpoint, gốc `https://hrm.{{domain}}/extapi/v1/`

`employee/create` · `employee/list` · `employee/list.basic` · `employee/get` ·
`employee/get.basic`

Xác thực `access_token_v2`. **Chỉ tạo và đọc** — không có `employee/edit`, không có nghỉ
việc (trường `is_terminated` có trong phản hồi nhưng không endpoint nào đặt được).

Payload `employee/create` là payload giàu nhất trong cả bộ API của Base, và **rất Việt Nam**:
dân tộc, hộ khẩu thường trú (tỉnh/huyện/xã), CCCD + ngày/nơi cấp, mã số thuế, số BHXH,
**lương vùng 1–4**, người phụ thuộc, **quan hệ với chủ hộ (22 mã: 00 chủ hộ → 21 chắt, 99
khác)**.

## HAI HỆ LƯƠNG KHÁC NHAU — đây mới là điểm mấu chốt

**Base**: `salary`, `basic_salary`, `sc_{id}` (thành phần lương), `inso_area` (lương vùng
1–4) → hệ lương **doanh nghiệp**, theo mức lương tối thiểu vùng.

**CloneBase** (`hrm_profiles`, `0013_hrm.sql:10`): `staff_type`, `rank_title`, `rank_code`
(ngạch), `salary_step` (bậc), `salary_coef` (hệ số), `step_date`, `grade_group`,
`raise_cycle_months`, `raise_delay_months` (nâng lương thường xuyên / bị chậm),
`position_allowance` (phụ cấp chức vụ), `seniority_pct` (thâm niên) → hệ lương **công chức,
viên chức**, theo ngạch–bậc–hệ số.

Không phải bên nào thiếu. **Hai chế độ pháp lý khác nhau.** Base bán cho doanh nghiệp,
CloneBase cho cơ quan nhà nước. Nếu sau này bán cho cả hai thì phải đỡ **cả hai hệ**, không
phải chọn một.

## Chỗ CloneBase đi trước — 22 bảng so với một bản ghi

`hrm_profiles` có các trường Base **không có trường nào tương đương**:
`political_theory` (lý luận chính trị) · `state_mgmt` (quản lý nhà nước) · `party_date`
(ngày vào Đảng) · `unions` (đoàn thể) · `it_level` · `foreign_language` · `religion` ·
`hometown` (quê quán)

Đây là các mục **bắt buộc** trong hồ sơ công chức (mẫu 2C-BNV). Base không có.

22 bảng `hrm_*`, trong đó Base không có gì tương đương: `hrm_decisions` (quyết định) ·
`hrm_salary_history` (diễn biến lương) · `hrm_rewards` (khen thưởng) · `hrm_violations` +
`hrm_violation_rules` (kỷ luật) · `hrm_job_positions` + `hrm_job_position_quotas` (vị trí
việc làm + biên chế) · `hrm_change_requests` (đề nghị sửa hồ sơ) · `hrm_contracts` +
`hrm_contract_types` · `hrm_documents` + `hrm_doc_types` + `hrm_doc_templates` ·
`hrm_leaves` + `hrm_leave_reasons` · `hrm_reminders` · `hrm_custom_fields` +
`hrm_custom_values`

## Lần thứ chín và mười tôi suýt ghi nhầm

**Người phụ thuộc.** Base có khối `dependant_*`, tôi tưởng ta chỉ có một liên hệ khẩn cấp.
Kiểm `0013_hrm.sql:106`: `hrm_dependents(full_name, relation, dob, id_number, tax_code,
is_tax_dependent, from_date, to_date)` — **đã có**, khớp cả `is_dependant` +
`dependant_accepted_date` + `dependant_end_date` của Base.

**Lịch sử công tác.** `hrm_work_history` **đã có** (`0013_hrm.sql:28`).

## KHÁC BIỆT THẬT

### 1. `work_history` hai bên là HAI THỨ KHÁC NHAU

| | Cột | Nghĩa |
|---|---|---|
| Base | `work_company_N`, `work_title_N`, `work_location_N`, `work_duration_N`, `work_desc_N` | **Nơi từng làm trước khi vào** — lý lịch nghề nghiệp |
| CloneBase | `from_date, to_date, unit, position, decision_no, decision_id` | **Quá trình công tác trong cơ quan** — gắn số quyết định |

Cái nào cũng cần, **cái nào cũng không thay được cái kia**. CloneBase chưa lưu nơi làm việc
trước khi vào cơ quan.

### 2. Thành phần hộ gia đình

Base lưu cho mỗi thành viên: `dependant_phone`, `dependant_address`, `dependant_job`,
`is_emergency`, **`belongs_to_household`**, **`relationship_with_homeowner`** (22 mã),
`member_gender`, `member_nationality`, `member_ethnicity`, `member_city/district/ward`,
`member_insurance_number`.

`hrm_dependents` của CloneBase không có các cột này. Với cơ quan nhà nước thì **quan hệ với
chủ hộ** và **nằm trong hộ khẩu** là mục có trong biểu mẫu — đáng bổ sung.

### 3. Học vấn dạng nhiều dòng

Base: `education_school_N`, `education_location_N`, `education_duration_N`,
`education_degree_N`, **`education_highest_N`** (đánh dấu bằng cao nhất).

CloneBase: `education_level` + `major` — **một giá trị**, cộng `hrm_trainings` (khoá đào tạo
bồi dưỡng: `course`, `institution`, `certificate`). Phủ **một phần**, hình dạng khác: không
có danh sách trường đã học kèm cờ "bằng cao nhất".

### 4. Địa chỉ có cấu trúc

Base tách `address_city` / `address_district` / `address_ward` và
`permanent_residence_city/district/ward`. CloneBase để `permanent_address`,
`current_address` dạng văn bản tự do. Không tách thì không thống kê, không lọc theo địa bàn.

## Một ý Base làm mà đáng học — hợp với lệnh thường trực số 2

Base **khoá theo NHÓM TRƯỜNG NHẠY CẢM**: `salary_input`, `legal_input`, `education_input`,
`work_input`, `relation_input` — **mặc định 0**, phải bật rõ ràng mới đọc/ghi được nhóm đó.

Tức lương, giấy tờ pháp lý (CCCD/BHXH/thuế), học vấn, lịch sử làm việc và gia đình mỗi nhóm
là một cửa riêng, không mở kèm theo hồ sơ.

Hợp với quy tắc **kiểm quyền 2 lớp** của ta, nhưng ở mức **nhóm trường** chứ không chỉ mức
bản ghi. **Chưa kiểm** `hrm` của CloneBase có khoá theo nhóm trường chưa. Không đoán — để
lần sau đọc mã.

## Vụn

`is_virtual` — "nhân sự ảo": bản ghi nhân sự không gắn tài khoản thật. CloneBase chưa có
khái niệm này; chưa rõ có cần không.

## Việc tiếp

- [ ] Table API — phân hệ cuối trong nhóm lõi
- [ ] Kiểm `hrm` có khoá theo nhóm trường nhạy cảm chưa
- [ ] Nơi làm việc trước khi vào cơ quan (lý lịch nghề nghiệp)
- [ ] Quan hệ với chủ hộ + nằm trong hộ khẩu
- [ ] Địa chỉ tách tỉnh/huyện/xã
