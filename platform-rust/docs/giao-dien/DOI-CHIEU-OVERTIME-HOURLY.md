# Đối chiếu Tăng ca + Làm theo giờ (Base Overtime · Hourly) ↔ CloneBase `att_*`, `to_*`

> **Nguồn Base:** 25 bài Base Overtime + 12 bài Base Hourly (skill `base-assistant`).
> **Nguồn CloneBase:** `0018_attendance.sql` (`att_*`), các bảng `to_*`, `dl_delegations`.
>
> ⚠️ **Tài liệu này ĐÍNH CHÍNH một câu sai của chính tôi** trong
> [KHAO-SAT-19-PHAN-HE-KHONG-CO-DOI-UNG.md](KHAO-SAT-19-PHAN-HE-KHONG-CO-DOI-UNG.md). Xem mục 0.

---

## 0. ⚠️ Đính chính: tôi đã viết sai trong bản khảo sát

Sáng nay trong bản khảo sát tôi viết, ở dòng Schedule: *"`att_*` chấm công, **nhưng không có phân
ca**"*, và ở dòng Overtime: *"`att_*` ghi giờ, **không có đề xuất tăng ca**"*.

**Cả hai đều SAI.** Kho có đủ cả hai, và còn nhiều hơn thế.

**Tôi đã sai thế nào:** tôi `grep` theo **tên cột** (`overtime`, `comp_leave`, `ot_hours`…) — không
ra gì — rồi định kết luận. Nhưng danh sách **tên bảng** có ngay `att_overtime`, `att_shifts`,
`att_schedules`, `att_swaps`, `to_comp_grants`. **Cột không có tên đó vì BẢNG mới mang tên đó.**

Đây là **lần thứ bảy trong ngày** cùng một họ lỗi — kết luận từ việc *không tìm thấy* thay vì từ việc
*đọc khai báo*. Khác biệt lần này: tôi bắt được **trước khi viết tài liệu đối chiếu**, nhưng **sau
khi đã viết nó vào bản khảo sát**. Nên bản khảo sát phải sửa, và đã sửa.

> **Quy tắc bổ sung, rút ra từ chính lỗi này:**
> `grep` theo tên **cột** không thay được việc đọc danh sách tên **bảng**. Một năng lực đủ lớn thì
> nó **là một bảng**, không phải một cột trong bảng khác.

---

## 1. Base Overtime (25 bài) ↔ `att_overtime`

### 1.1 Ta có gì — một hệ tăng ca hoàn chỉnh

[`att_overtime`](../../crates/platform-core/migrations/0018_attendance.sql):

```
user_id · department_id · date · start_time · end_time · hours · reason
status · approver_id · warnings            ← cảnh báo khi xác nhận (Base bài 13)
decided_by · decided_at · decision_note
comp_mode ('pay') · comp_choice            ← TRẢ TIỀN hay NGHỈ BÙ (Base bài 15)
day_type · night_hours                     ← ngày thường/lễ + GIỜ ĐÊM
actual_start · actual_end · actual_hours   ← ĐĂNG KÝ TRƯỚC vs THỰC TẾ
actual_status · actual_note · actual_by · actual_at   ← xác nhận sau (Base bài 10, 12)
```

Và **nghỉ bù là một sổ riêng**: `to_comp_grants` với `source_type` + `source_id` (đa hình, nên tăng
ca sinh được nghỉ bù), `hours`, `days`, **`expires_on`** (hạn dùng), `status` = `active | revoked`.

**Uỷ quyền duyệt** (Base bài 11): `dl_delegations` — có, ở tầng dùng chung.

### 1.2 Khác biệt thật — Overtime

| # | Base có, ta không | Bài |
|---|---|---|
| 1 | **Chính sách tăng ca** như một thực thể: nhóm chính sách, **trường tùy chỉnh cho chính sách**, **công thức tùy chỉnh cho chính sách** | 5, 6, 18, 21 |
| 2 | **Người duyệt theo điều kiện** | 19 |
| 3 | **Quyền chỉnh sửa đề xuất theo trạng thái** | 20 |
| 4 | **Khoá đề xuất tăng ca** | 24 |
| 5 | **Duyệt/xác nhận hàng loạt** | 17 |
| 6 | **Chu kỳ tính của hệ thống** | 22 |
| 7 | **Tự tính giờ tăng ca theo giờ chấm công** | 1 |
| 8 | Xuất Excel giờ tăng ca + xuất toàn hệ thống | 8, 9 |
| 9 | Nhắc duyệt/xác nhận | 4 |
| 10 | Trang tổng quan | 14 |

| # | **Ta có, Base (25 bài) không nhắc** |
|---|---|
| A | ~~**`night_hours`** — tách riêng giờ làm đêm~~ **ĐÃ THU HẸP 29/12** → mốc **22:00–06:00 là thiết lập mang NGHĨA LUẬT** (`night_start`/`night_end`, phụ cấp đêm 30 %, thêm 20 % khi làm thêm ban đêm vào ngày làm thêm) — **Base không gợi ý con số nào**. Riêng việc *tách giờ đêm* thì Base **có làm được**, bằng đường khác: khung giờ làm thêm khai được cờ ca qua đêm, mỗi khung mang hệ số riêng cho ngày thường / nghỉ / lễ. |
| B | **`to_comp_grants.expires_on`** — nghỉ bù **có hạn dùng**, thu hồi được |
| C | **`warnings`** lưu ngay trên bản ghi, không chỉ cảnh báo lúc bấm |

> **Dòng A đã thu hẹp**, do phiên đo Schedule chỉ ra và tôi kiểm lại thấy đúng. Đó là **lỗi cùng họ** với sáu lần
> tôi mắc trong ngày, chỉ đổi chiều: tôi sai khi `grep` một **cột** rồi kết luận về **ta**; ở đây tôi sai khi đo **một app**
> (Overtime, 25 bài) rồi kết luận về **họ** — năng lực ấy nằm ở app Schedule (72 bài).
>
> Thành quy tắc đo thứ 5, đã ghi vào
> [KET-LUAN-BASE-LA-CAI-KHUON.md](KET-LUAN-BASE-LA-CAI-KHUON.md): **bảng "ta có mà họ không có" là chỗ dễ sai
> nhất trong một tài liệu đối chiếu** — mỗi dòng phải dẫn được bài hoặc endpoint chứng minh họ *không* có; dẫn không
> được thì bỏ vế "họ không".

**Nhận xét:** mục 1, 2, 3, 4, 5 của bảng trên **đều đã có sẵn ở `req_*`** (`req_types.fields`,
`req_types.steps` + `req_approvers`, `req_locked_files`, xem
[DOI-CHIEU-EXPENSE.md](DOI-CHIEU-EXPENSE.md) mục 2.3). Nếu tăng ca được dựng như một **loại đề xuất**
thì năm mục đó là **nối**, không phải dựng.

---

## 2. Base Hourly (12 bài) ↔ `att_shifts`, `att_schedules`, `att_swaps`

> **Lưu ý phạm vi:** Base có **cả** Schedule (71 bài) **và** Hourly (12 bài). Hourly là biến thể
> *"trả lương theo giờ"*. Phần phân ca của Hourly trùng Schedule — **Schedule đang được một phiên
> khác đo**, tài liệu đó sẽ đi sâu hơn về công thức tính công. Ở đây chỉ đo phần Hourly riêng.

### 2.1 Ta có gì

**`att_shifts`** — mẫu ca: `code`, `name`, `start_time`, `end_time`, `break_start/end`,
`break_minutes`, **`work_units`** (công quy đổi), **`late_grace`**, **`early_grace`** (dung sai
muộn/sớm), `color`, `is_default`.

**`att_schedules`** — phân ca: `user_id`, `date`, `shift_id`, `is_off`, `group_id`,
**`status` mặc định `'draft'` + `published_at` + `published_by`** — tức **phân ca nháp rồi công bố**,
có `UNIQUE (user_id, date)`.

**`att_swaps`** — **đổi ca**: `requester_id`, `target_id`, `date`, `target_date`, `reason`, `status`,
`approver_id`, `decided_by/at/note`. Đúng bài 9 của Base (*"Đổi ca / Chuyển ca / Trả ca"*).

Cộng: `att_open_shifts` (ca trống), `att_open_claims` (nhận ca trống), `att_unavailability` (báo bận),
`att_schedule_locks` (khoá bảng phân ca), `att_groups` + `att_group_members`, `att_locations`.

### 2.2 Khác biệt thật — Hourly

| # | Base có, ta không | Bài |
|---|---|---|
| 1 | **Lương theo giờ cho từng nhân viên** | 3 |
| 2 | **Công thức tính công cho lịch làm việc** | 2 |
| 3 | **Vai trò** trong phân ca | 4 |
| 4 | **Chu kỳ tính công** + cấu hình ngày bắt đầu chu kỳ | 6, 8 |
| 5 | Tạo ca hàng loạt · sao chép ca | 7, 11 |

| # | **Ta có, Base (12 bài) không nhắc** |
|---|---|
| A | **Ca trống + nhận ca** (`att_open_shifts`, `att_open_claims`) |
| B | **Báo bận trước** (`att_unavailability`) |
| C | **Khoá bảng phân ca** (`att_schedule_locks`) |
| D | **Dung sai muộn/sớm ngay trên mẫu ca** (`late_grace`, `early_grace`) |
| E | **Nháp → công bố** cho bảng phân ca |

**Mục 1 (lương theo giờ) là chỗ hở thật và đáng kể**: `payroll` của ta tính theo **hệ số + bậc**
(`hrm.salary_coef`, `hrm.salary_step`), không có đường lương theo giờ. Với lao động hợp đồng
(bảo vệ, tạp vụ) thì đây là thứ còn thiếu.

---

## 3. Điều rút ra

Khảo sát xếp Overtime (25 bài) và Hourly (12 bài) vào *"ta không có đối ứng"*. Đo sâu thì **cả hai
đều đã có phần lớn**, và phần thiếu chia làm hai loại rạch ròi:

- **Loại nối** (dựng trên `req_*` đã có): chính sách có trường tùy chỉnh, người duyệt theo điều kiện,
  quyền sửa theo trạng thái, khoá đề xuất, duyệt hàng loạt.
- **Loại dựng thật**: **lương theo giờ** trong `payroll`, **công thức tính công** cho lịch làm việc,
  **chu kỳ tính công**, tự tính giờ tăng ca từ giờ chấm công.

Cộng với bốn phân hệ đo trước (Expense, Test, Knowledge, Case), **sáu phân hệ nhóm A đầu tiên đều có
sẵn phần lõi.** Con số "338 bài còn lại" tiếp tục nói quá lên về khối lượng thật.

---

## 4. Việc tiếp (ghi nhận, chưa làm)

- [ ] **Lương theo giờ trong `payroll`** — chỗ hở thật, chạm `pr_*` và `payroll/src.rs`.
- [ ] **Chu kỳ tính công** + công thức tính công cho lịch làm việc — chờ tài liệu Schedule của phiên
      khác để khỏi quyết trùng.
- [ ] **Tự tính giờ tăng ca từ `att_punches`** — ta đã có cả giờ chấm công lẫn bảng tăng ca, chưa nối.
- [ ] Xuất Excel giờ tăng ca — `assets_xlsx.rs` có sẵn.
