# Đối chiếu Lương (Base Payroll) ↔ CloneBase `payroll`

> **Nguồn:** 41 bài hướng dẫn Base Payroll (skill `base-assistant`,
> `references/modules/base-payroll.md`) + mã CloneBase (`0032_payroll.sql`,
> `0704_goi9_payroll_sla.sql`, `payroll.rs`, `payroll/{formula,src,cfg,svc,taxs,words,r_main,r_extra,reauth,overview}.rs`).

> ## ⚠️ TÀI LIỆU NÀY SỬA MỘT KẾT LUẬN SAI CỦA CHÍNH TÔI
>
> `KET-LUAN-BASE-LA-CAI-KHUON.md` viết rằng sau khi rà hết, **chỗ hở thật duy nhất còn lại là
> "động cơ công thức kiểu Excel của Base"**. **Sai.** CloneBase đã có động cơ công thức riêng:
> [`payroll/formula.rs`](../../crates/platform-web/src/payroll/formula.rs) — **810 dòng**, có
> `tokenize` → `parse` → `evaluate` đầy đủ (AST thật, không phải thay chuỗi), **19 tên hàm**, và
> `pr_columns.formula` để người dùng tự đặt công thức cho từng cột.
>
> Đây là **lần thứ ba trong ngày** tôi viết "ta thiếu X" rồi phải rút lại, và **vẫn cùng một kiểu
> lỗi**: kết luận từ việc *không tìm thấy*, thay vì đọc khai báo. Hai lần trước là
> `DOI-CHIEU-API-OFFICE.md` và `DOI-CHIEU-API-HRM.md`.

---

## 1. Base Payroll có gì

Base Payroll **là một bảng tính dựng được**, không phải bộ công thức lương dựng sẵn:

- **Mẫu bảng lương chính / phụ**, xoá mẫu, cột mặc định hàng tháng, thêm cột vào bảng lương.
- **Cài đặt công thức trong mẫu bảng lương** + *"Ý nghĩa của system fields trong Payroll"*.
- **Kéo dữ liệu từ phân hệ khác**: trường tùy chỉnh **HRM**, **Schedule**, **Hourly**;
  **Timesheet**; **Overtime theo hệ số**; lương thành phần từ HRM; nhập từ bảng lương khác.
- **Chu kỳ lương** có khoảng thời gian áp dụng; **tính lương cắt chặng** (đổi lương giữa tháng).
- **Duyệt**: hoàn thiện và duyệt bảng lương, **thời hạn cho người duyệt**.
- **Phiếu lương**: gửi cho nhân sự, in hàng loạt, in từng người ra PDF.
- **Mẫu in**: theo Excel, theo Word, theo khu vực chuyên môn; xuất dữ liệu ra Excel.
- **Đề xuất ứng tiền lương**; bảng lương tổng hợp; thêm/xoá nhân sự hàng loạt; phân quyền thao tác.
- 7 bài FAQ: đổi lương giữa tháng, thiếu nhân sự trong chu kỳ, đi làm ngày lễ, nhân sự không dùng
  Base, tăng ca không chuyển sang Payroll.

---

## 2. CloneBase `payroll` có gì

**11 bảng `pr_*`** ([0032_payroll.sql](../../crates/platform-core/migrations/0032_payroll.sql)).

### 2.1 Cũng là bảng tính dựng được — cùng mô hình với Base

| Thành phần | Nơi khai báo |
|---|---|
| Mẫu bảng lương | `pr_templates` |
| **Cột do người dùng đặt** | `pr_columns`: `code`, `name`, `kind`, `grp` (`income`/`deduction`), **`formula TEXT`**, `show_on_slip`, `source`, `role` |
| **Hằng số đặt tên** | `pr_constants`: `code`, `name`, `value`, `source` |
| Kỳ lương | `pr_periods`: `month`, `year`, `kind` (`monthly`…), **`def_json`** (chụp lại định nghĩa lúc chạy), **`sources_json`**, **`sync_json`** |
| Dòng lương | `pr_rows`: `data` (nhập tay) / **`calc`** (tính ra) / `errors` / `warnings`, `UNIQUE (period_id, user_id)` |

### 2.2 Động cơ công thức

[`formula.rs`](../../crates/platform-web/src/payroll/formula.rs), 810 dòng, `tokenize` (:108) →
`parse` (:321) → `evaluate` (:466). **19 tên hàm, mỗi hàm có cả tên tiếng Anh lẫn tiếng Việt:**

| Tiếng Anh | Tiếng Việt |
|---|---|
| `SUM` | `TONG` |
| `IF` | `NEU` |
| `AND` / `OR` / `NOT` | `VA` / `HOAC` / `KHONG` |
| `ROUND` / `ROUNDUP` / `ROUNDDOWN` | `LAMTRON` / `LAMTRONLEN` / `LAMTRONXUONG` |
| `MIN` / `MAX` / `ABS` | — |
| **`THUE_TNCN`** | thuế TNCN luỹ tiến, nhận bảng bậc thuế (`tax: Option<&[Bracket]>`) |

### 2.3 Nguồn dữ liệu hệ thống

[`src.rs`](../../crates/platform-web/src/payroll/src.rs) — *"Nguồn dữ liệu hệ thống cho cột/hằng
số bảng lương"*. Các khoá: **`hrm.salary_coef`** (hệ số lương), **`hrm.salary_step`** (bậc lương),
**`hrm.position_allowance`** (phụ cấp chức vụ), **`hrm.tnvk`** (thâm niên vượt khung),
`hrm.dependents` (người phụ thuộc), `att` (chấm công), `adv` / `adv.total` (tạm ứng), `cfg`,
`src.months`.

Một nét thiết kế đáng ghi: *"Module nguồn chưa có bảng/hàm thì KHÔNG lỗi: cột để trống và cảnh
báo"*, và *"Không ghi số liệu lương vào cảnh báo (chỉ tên người, tên trường thiếu)"* — kỷ luật PII
ngay trong thông báo lỗi.

### 2.4 Phần còn lại

| Khối | Nơi |
|---|---|
| Nhật ký kỳ lương | `pr_logs` |
| **Theo dõi đã xem / đã xác nhận phiếu lương** | `pr_slip_views`: `viewed_at`, `confirmed_at`, `confirm_note` |
| **Thắc mắc phiếu lương, có hội thoại** | `pr_inquiries` + `pr_inquiry_messages` |
| **Tạm ứng lương, trừ vào kỳ cụ thể** | `pr_advances`: `deduct_ym`, `deducted_period_id` |
| **Quyết toán thuế TNCN, có uỷ quyền** | `pr_tax_settlements`: `authorized`, `authorized_by`, `self_registered` |
| Thuế | `taxs.rs` |
| **Đọc số thành chữ tiếng Việt** | `words.rs` |
| **Xác thực lại khi xem lương** | `reauth.rs` |
| Hạn duyệt bảng lương | `0704_goi9_payroll_sla.sql` |

---

## 3. KHÁC BIỆT THẬT

### Base có, CloneBase không có

| # | Thiếu | Base (bằng chứng) | CloneBase |
|---|---|---|---|
| 1 | **Bộ hàm rộng hơn nhiều** | Base HRM: ~300 hàm kiểu Excel (đo ở `KET-LUAN-BASE-LA-CAI-KHUON.md`) | 19 hàm. Đủ cho lương hành chính, thiếu nếu khách muốn công thức lạ |
| 2 | **Mẫu in theo Word / Excel** | 3 bài mẫu in (Excel, Word, phiếu cá nhân) | Có in nhưng không thấy cơ chế mẫu in người dùng tự nạp |
| 3 | **Tính lương cắt chặng** | *"Hướng dẫn cách tính lương cắt chặng"* | `pr_periods` một khoảng/kỳ; chưa thấy chia chặng khi đổi lương giữa tháng |
| 4 | **Nhập dữ liệu từ bảng lương khác** | *"Nhập dữ liệu từ bảng lương khác"*, *"Cách Import thêm dữ liệu vào bảng lương"* | Chưa thấy đường nhập |
| 5 | **Bảng lương tổng hợp** | *"Tính năng bảng lương tổng hợp"* | `pr_periods.kind` có nhưng mới thấy `monthly` |
| 6 | **Kéo từ Schedule / Hourly / Overtime theo hệ số** | 4 bài thiết lập nguồn | Nguồn chỉ `hrm.*`, `att`, `adv`, `cfg` |
| 7 | **In theo khu vực chuyên môn** | *"In bảng lương theo Khu vực chuyên môn"* | Không có khái niệm khu vực |

### CloneBase có, Base (theo 41 bài) KHÔNG có

| # | Chức năng | Bằng chứng |
|---|---|---|
| A | **Hàm `THUE_TNCN`** — thuế thu nhập cá nhân luỹ tiến là **một hàm dựng sẵn**, nhận bảng bậc thuế | `formula.rs:466` (`tax: Option<&[Bracket]>`). Base tách thành app riêng (Base PIT) |
| B | **Tên hàm tiếng Việt song song tiếng Anh** — `TONG`, `NEU`, `VA`, `HOAC`, `LAMTRONLEN`… | `formula.rs` |
| C | **Nguồn lương công chức nối sẵn**: hệ số, bậc, phụ cấp chức vụ, **thâm niên vượt khung** | `src.rs` khoá `hrm.salary_coef`, `hrm.salary_step`, `hrm.position_allowance`, `hrm.tnvk` |
| D | **Thắc mắc phiếu lương có hội thoại hai chiều** | `pr_inquiries` + `pr_inquiry_messages` |
| E | **Theo dõi nhân sự đã xem và đã XÁC NHẬN phiếu lương** | `pr_slip_views.viewed_at`, `confirmed_at`, `confirm_note` |
| F | **Tạm ứng trừ vào đúng kỳ, có dấu vết** | `pr_advances.deduct_ym`, `deducted_period_id` |
| G | **Quyết toán thuế TNCN có uỷ quyền / tự đăng ký** | `pr_tax_settlements.authorized`, `self_registered` |
| H | **Xác thực lại mật khẩu khi mở bảng lương** | `reauth.rs` |
| I | **Đọc số tiền thành chữ tiếng Việt** (bắt buộc trên chứng từ) | `words.rs` |
| J | **Chụp lại định nghĩa mẫu vào từng kỳ** — sửa mẫu sau không làm sai kỳ đã chốt | `pr_periods.def_json` |
| K | **Lỗi và cảnh báo tách riêng từng dòng**, không đưa số tiền vào cảnh báo | `pr_rows.errors`, `warnings`; ghi chú đầu `src.rs` |

---

## 4. Điều quan trọng nhất rút ra

Phân hệ này là **ví dụ tốt nhất trong cả kho** cho thứ HCTH gọi là **"cái bàn đa năng"**, và nó đã
tồn tại sẵn:

> **Mẫu + cột người dùng tự đặt + công thức + hằng số + nguồn dữ liệu** — đúng mô hình Base —
> **nhưng các cột của chế độ công chức Việt Nam (hệ số, bậc, phụ cấp chức vụ, thâm niên vượt khung,
> thuế TNCN luỹ tiến) đã được nối sẵn làm nguồn và làm hàm.**

Tức là **không phải chọn một trong hai**. Không phải "khuôn trống như Base" hay "cột cứng như sản
phẩm cấu hình". Mà là **khuôn, với phần luật đã quy định được lắp sẵn vào khuôn đó**. Ai dùng cũng
chạy ngay, ai muốn khác vẫn sửa được công thức.

Đó chính là câu trả lời cho `KET-LUAN-BASE-LA-CAI-KHUON.md`: hướng đi không phải là "mở hết ra cho
giống Base", mà là **nhân rộng mô hình của `payroll` sang các phân hệ khác**.

---

## 5. Việc tiếp (ghi nhận, chưa làm)

- [ ] **Mở rộng bộ hàm** `formula.rs` — hiện 19, nên thêm nhóm ngày tháng và tra cứu. Chạm lương
      nên phải có phép thử hợp đồng trước khi sửa.
- [ ] **Tính lương cắt chặng** khi đổi hệ số/bậc giữa tháng — nghiệp vụ nâng lương định kỳ của ta
      **chắc chắn gặp**, Base đã có bài riêng.
- [ ] **Mẫu in người dùng tự nạp** (Word/Excel) — hợp cả hai bài toán.
- [ ] Nguồn **chấm công / tăng ca theo hệ số** — hiện chỉ có `att` thô.
- [ ] Soi `tables_formula.rs` của phân hệ `tables` xem có **trùng** `payroll/formula.rs` không —
      nếu trùng thì gộp làm một động cơ dùng chung, đây là câu hỏi còn treo từ
      `KET-LUAN-BASE-LA-CAI-KHUON.md`.
