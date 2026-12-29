# Đối chiếu Chi phí (Base Expense) ↔ CloneBase — phân hệ ta KHÔNG có

> **Nguồn Base:** 29 bài Base Expense (skill `base-assistant`, `references/modules/base-expense.md`).
> **Nguồn CloneBase:** migration `pr_advances`, `gpmb_payments`, `req_*` (15 bảng); `automation.rs`.
>
> **Đây là phân hệ nhóm A quan trọng nhất** theo
> [KHAO-SAT-19-PHAN-HE-KHONG-CO-DOI-UNG.md](KHAO-SAT-19-PHAN-HE-KHONG-CO-DOI-UNG.md): nghiệp vụ Ban
> QLDA làm nhiều nhất — **tạm ứng → thanh toán → hoàn ứng** — mà ta không có phân hệ nào.

---

## 1. Base Expense có gì (29 bài)

Trục của phân hệ là **bộ hồ sơ**, không phải "cái hoá đơn":

| Tầng | Nội dung | Bài |
|---|---|---|
| **Bộ hồ sơ** | loại bộ hồ sơ · **trường tùy chỉnh loại bộ hồ sơ** · **mẫu in bộ hồ sơ** · tạo bằng Excel · **liên kết bộ hồ sơ theo CẤU TRÚC CÂY** | 4, 6, 7, 11, 12, 14 |
| **Chi phí** | loại chi phí · **trường tùy chỉnh loại chi phí** · **người duyệt có ĐIỀU KIỆN theo loại chi phí** · duyệt tạm ứng/thanh toán | 5, 8, 9, 15 |
| **Bốn loại chi phí** | **tạm ứng** · **thanh toán** (giao diện cơ bản + nâng cao) · **trả trước** · **hoàn ứng** | 3, 13, 21, 22, 23 |
| **Khoản tiền ra** | độc lập · từ chi phí · từ Excel · **định kỳ** · trường tùy chỉnh | 16, 17, 20, 24, 25, 26, 27 |
| **Hoá đơn** | tạo hoá đơn · **một hoá đơn gắn NHIỀU hạng mục/chi phí** | 1, 19 |
| **Nối phân hệ** | Request/Workflow → tạm ứng · Request → chi phí thanh toán · chi phí thanh toán → (tự động) · khoản tiền ra → (tự động) | 2, 18, 28, 29 |

Đọc kỹ thì đây là **sổ công nợ phải trả hoàn chỉnh**: vòng đời tiền đi từ *đề xuất* → *chi phí* →
*khoản tiền ra* → *hoá đơn*, mỗi chặng có loại riêng, trường tùy chỉnh riêng, người duyệt riêng.

---

## 2. CloneBase có gì — **không phải "không có gì"**

Tôi định mở đầu bằng *"ta không có dòng mã nào"*. Kiểm theo quy tắc 3 thì **sai**. Ta có **hai dòng
tiền ra chuyên dụng** và **một xương sống duyệt đầy đủ**.

### 2.1 `pr_advances` — tạm ứng lương, có vòng khấu trừ KHÉP KÍN

```
user_id · amount · reason · needed_date
status · decided_by · decided_at · decision_note      ← luồng duyệt
deduct_ym · deducted_period_id                        ← khấu trừ lại từ kỳ lương
```

Đây **đúng là nghiệp vụ "tạm ứng rồi hoàn ứng"** mà bài 3 và bài 23 của Base nói — nhưng **chỉ cho
lương**, không cho chi phí nói chung. Và nó là nguồn `adv` trong `payroll/src.rs`.

### 2.2 `gpmb_payments` — chi trả bồi thường, có **số phiếu chi**

```
case_id · pay_date · amount · voucher_no · content
```

`voucher_no` = **số phiếu chi**. Ta đã có khái niệm chứng từ chi, nhưng buộc vào **một hồ sơ GPMB**.

### 2.3 Xương sống duyệt đã ĐẦY ĐỦ ở `req_*` (15 bảng)

Đây là phần quan trọng nhất của tài liệu này:

| Thứ Base Expense cần | Ta đã có |
|---|---|
| Loại chi phí có **trường tùy chỉnh** | `req_types.fields` |
| **Người duyệt có điều kiện** theo loại | `req_types.steps` + `req_approvers` (`step_id`, `grp`, `kind`) |
| **Mẫu in** bộ hồ sơ | `req_print_templates` |
| **Số hiệu chứng từ** tự sinh | `req_types.counter_enabled`, `counter_pattern`, `counter_start` |
| Theo dõi, nhãn, nhắc, lịch sử, tệp khoá | `req_followers`, `req_labels`, `req_reminders`, `req_history`, `req_locked_files` |
| Nối sang quy trình/việc | `req_links`, `req_task_links`, `req_steps` |

**Tức bài 2, 15, 18 của Base — *"tích hợp Request/Workflow tạo chi phí tạm ứng"*, *"thiết lập người
duyệt có điều kiện theo loại chi phí"* — đứng trên đúng những thứ ta đã dựng xong.**

---

## 3. KHÁC BIỆT THẬT — chỗ hở là **SỔ TIỀN**, không phải bộ máy duyệt

| # | Thiếu | Base | Ta |
|---|---|---|---|
| 1 | **Bộ hồ sơ** như một thực thể, có loại + trường tùy chỉnh + **liên kết theo cây** | 6 bài | Không có |
| 2 | **Khoản tiền ra** độc lập với chi phí, có trường tùy chỉnh | 7 bài | Chỉ `gpmb_payments` buộc vào hồ sơ GPMB |
| 3 | **Hoá đơn**, và **một hoá đơn gắn nhiều hạng mục** | 2 bài | Không có |
| 4 | **Chi phí trả trước** | bài 22 | Không có |
| 5 | **Khoản thanh toán ĐỊNH KỲ** | bài 25 | Không có |
| 6 | **Tạm ứng/hoàn ứng cho chi phí nói chung** | bài 3, 23 | Chỉ cho **lương** (`pr_advances`) |
| 7 | **Nhập Excel** ở cả ba tầng (bộ hồ sơ, khoản thanh toán, khoản tiền ra) | 3 bài | Không có; `assets_xlsx.rs` có sẵn hạ tầng |
| 8 | **Tự động chuyển dữ liệu** từ chi phí/khoản tiền ra sang nơi khác | bài 28, 29 | `automation.rs` không có hành động nào về tiền |

**Ta có, Base không có:** `pr_advances.deducted_period_id` — **khấu trừ tạm ứng thẳng vào kỳ lương**.
Base tách Expense và Payroll thành hai phân hệ; 29 bài Expense không nhắc việc trừ tạm ứng vào lương.
Với cơ quan trả lương theo hệ số thì đây là vòng khép kín thật.

---

## 4. Tôi tưởng là thiếu / tưởng là có — kiểm lại thì KHÁC

**4.1 — Suýt viết "ta không có dòng mã nào".** Sai. `pr_advances` có đúng vòng tạm ứng → khấu trừ,
`gpmb_payments` có số phiếu chi, và `req_*` có **toàn bộ** bộ máy duyệt mà Base Expense đứng lên.
Lỗi sẽ cùng loại với sáu lỗi đã ghi: **kết luận từ việc không tìm thấy tên phân hệ**, trong khi năng
lực nằm ở phân hệ khác tên.

**4.2 — `automation.rs` có chuỗi `"advance"`, suýt mừng.** Mở ra đọc thì
[`automation.rs:46`](../../crates/platform-web/src/automation.rs#L46):

```rust
const WF_OPS: [&str; 4] = ["advance", "rollback", "fail", "complete"];
```

Đó là **phép toán quy trình** (tiến bước / lùi bước / hỏng / xong), **không phải tạm ứng**. Đúng bẫy
va chạm chuỗi đã gặp hôm nay với `wf_j-ob_followers`. **`grep` khớp chữ, không khớp nghĩa.**

---

## 5. Điều quan trọng nhất rút ra

Nhìn vào mục lục 29 bài thì Base Expense trông như một phân hệ lớn phải dựng từ đầu. Đọc mã ta rồi
thì **khối lượng thật nhỏ hơn hẳn**, vì phần đắt nhất của một phân hệ chi phí — *loại có trường tùy
chỉnh, người duyệt có điều kiện theo loại, số hiệu chứng từ tự sinh, mẫu in, nhắc, lịch sử, khoá tệp*
— **ta đã dựng xong ở `req_*` và dùng chung được**.

Việc còn lại là **sổ tiền**: bộ hồ sơ (cây), khoản tiền ra, hoá đơn nhiều-hạng-mục, trả trước, định kỳ.

> Đây là ví dụ ngược với `kpi`: ở `kpi` thứ trông mềm (JSON có phiên bản) hoá ra **cứng**
> (`include_str!`); ở `expense` thứ trông như phải xây mới hoá ra **đã có sẵn hai phần ba nền**.
> Cả hai chỉ lộ ra khi **mở mã ra đọc**, không lộ ra khi đếm số bài.

---

## 6. Việc tiếp (ghi nhận, chưa làm — chạm `migrate.rs`)

- [ ] **Quyết trước: `expense` là phân hệ riêng, hay là một `req_types` chuyên biệt + sổ tiền?**
      Câu này quyết toàn bộ khối lượng. Theo mã hiện có, **phương án hai rẻ hơn nhiều**.
- [ ] Sổ tiền: bảng bộ hồ sơ (có `parent_id` cho cây), khoản tiền ra, hoá đơn, bảng nối
      hoá đơn ↔ nhiều hạng mục.
- [ ] **Mở rộng `pr_advances` thành tạm ứng chung**, hay giữ riêng cho lương — cần HCTH quyết, vì
      đụng vòng khấu trừ kỳ lương đang chạy đúng.
- [ ] Nhập Excel — `assets_xlsx.rs` đã có sẵn, là việc **nối** (xem
      [RA-LAI-DANH-SACH-TA-THIEU.md](RA-LAI-DANH-SACH-TA-THIEU.md) mục 2.2).
- [ ] Hành động tiền trong `automation.rs` — **không sửa lúc này**, phân hệ vừa có phiên khác chạm.
