# Phân tích chức năng và phase tiếp theo

> **Ngày:** 29/12/2026. **Cơ sở:** 25 tài liệu đối chiếu + khảo sát trong thư mục này
> ([00-CHI-MUC-DOI-CHIEU.md](00-CHI-MUC-DOI-CHIEU.md)), đo **45/45 phân hệ Base** + **Lark**.
>
> **Tài liệu này ĐỀ NGHỊ, không quyết.** HCTH chọn. Mọi mục dưới đây đều dẫn về một tài liệu đối
> chiếu có trích dẫn `file:line`, để HCTH kiểm chứ không phải tin.

---

## 1. Vì sao bản phân tích sáng nay không dùng được, và bản này khác chỗ nào

Sáng nay tôi đã đưa HCTH một lựa chọn phase A/B/C. **Nó dựa trên 14/45 phân hệ và một danh sách
"ta thiếu X" mà sau đó hoá ra sai 5/5 mục.** Nếu HCTH chọn theo nó thì đã đi sai đường.

Hôm nay đo hết 45/45 và **bắt được bảy lỗi của chính tôi**, tất cả cùng một họ: *kết luận từ việc
không tìm thấy, thay vì từ việc đọc khai báo*. Bảy lỗi đó ghi đủ ở
[00-CHI-MUC-DOI-CHIEU.md](00-CHI-MUC-DOI-CHIEU.md) và
[RA-LAI-DANH-SACH-TA-THIEU.md](RA-LAI-DANH-SACH-TA-THIEU.md).

**Khác biệt quan trọng nhất giữa hai bản:** bản sáng nay xếp việc theo *"Base có mà ta không có"*.
Bản này xếp việc theo **ba tầng khác hẳn nhau về khối lượng** — và phần lớn việc rơi vào tầng rẻ nhất.

---

## 2. Kết luận trung tâm

> **Thứ chặn mục tiêu "cái bàn đa năng bán được cho cơ quan khác" KHÔNG nằm trong danh sách tính
> năng. Nó nằm ở nền.**

Hai bằng chứng, cả hai đều kiểm được:

1. **Kho chưa có khái niệm "đơn vị".** Không bảng `tenant`/`org`/`agency`/`unit` nào; **không bảng
   nào có cột `tenant_id`/`org_id`/`agency_id`**. Đã có hai tài liệu quyết định
   (`QUYET-DINH-DA-DON-VI.md`, `CAI-BAN-DA-DON-VI.md`) nhưng **chưa một dòng mã**.
2. **Quy chế của một đơn vị đang được biên dịch vào tệp nhị phân.** `kpi.rs:145`
   `include_str!("kpi_data.json")`, phiên bản `QD09-2026-v1` — bộ tiêu chí 50 mục và 6 biểu mẫu
   1A/1B của **Quyết định 09/2026 của Ban này**. Chi tiết:
   [DOI-CHIEU-REVIEW-KPI.md](DOI-CHIEU-REVIEW-KPI.md).

Và điều này **không mua được từ đâu**: Base bán mỗi doanh nghiệp một bản riêng (tài liệu nền 8 bài
không nhắc đa tổ chức); Lark có `tenant` + Trusted Party nhưng **một–một, ngang hàng, không có cây,
không có admin tổng** ([DOI-CHIEU-LARK.md](DOI-CHIEU-LARK.md) §7). **Mô hình HCTH đã chốt là thứ cả
hai sản phẩm đều không có.** Đó vừa là chỗ chặn, vừa là **lợi thế duy nhất không ai sao chép được**.

---

## 3. Ba tầng việc — và vì sao con số "còn bao nhiêu %" gây hiểu nhầm

### Tầng 0 — NỀN (chặn mọi thứ khác)

| Việc | Vì sao |
|---|---|
| **Bảng đơn vị + cột đơn vị + lọc theo đơn vị ở tầng kiểm quyền** | Không có nó thì không bán được cho cơ quan thứ hai, dù làm xong mọi tính năng |
| **Gỡ `kpi_data.json` khỏi `include_str!`**, nạp theo đơn vị | Rẻ hơn vẻ ngoài: dữ liệu **đã tách sẵn** thành JSON và **đã có `current_version`** |

### Tầng 1 — NỐI và ĐỔI CHA (rẻ, vì phần lõi đã có)

Đây là phát hiện lớn nhất của ngày hôm nay. **Sáu phân hệ nhóm A đo sâu thì cả sáu đều đã có sẵn
phần lõi, chỉ gắn sai chỗ hoặc chưa nối:**

| Base | Phần lõi ta ĐÃ CÓ | Việc thật |
|---|---|---|
| **Expense** (29 bài) | Bộ máy duyệt đầy đủ ở `req_*`: `req_types.fields`, `.steps`, `req_approvers`, `req_print_templates`, bộ đếm số hiệu | Dựng **sổ tiền** (bộ hồ sơ, khoản tiền ra, hoá đơn) |
| **Test** (9 bài) | Động cơ thi thật ở `tr_quizzes`: trộn đề, `draw_count` rút ngẫu nhiên, giới hạn giờ/lượt, ngưỡng đạt, 4 kiểu câu hỏi | **Đổi cha**: tách ngân hàng câu hỏi khỏi bài thi, tách bài thi khỏi khoá học, nối sang `recruit` |
| **Knowledge** (7 bài) | `news_kb_*` 5 bảng + `news_library` (chỉ mục toàn văn), có cả **xác nhận đã đọc** | Thêm **cổng duyệt** — dùng `req_types.steps` đã có |
| **Case** (6 bài) | `ast_audits` (đoàn, phạm vi, kết luận) + `hrm_violation_rules` + `kpi_violations` | Thêm **chu kỳ lặp** (một nhóm cột) |
| **Overtime** (25 bài) | `att_overtime` đầy đủ: `comp_mode` trả-tiền-hay-nghỉ-bù, `night_hours`, đăng ký-vs-thực tế; `to_comp_grants` có hạn dùng | 5/10 mục thiếu **nằm sẵn ở `req_*`** |
| **Hourly** (12 bài) | `att_shifts` (`work_units`, dung sai), `att_schedules` (nháp→công bố), `att_swaps`, `att_open_shifts` | Chủ yếu là công thức và chu kỳ |

Cộng các mục **chỉ cần nối** đã ghi từ trước: `payroll`/`recruit`/`onboarding` → `docx_template.rs`
(6 phân hệ đã dùng), `recruit` → Excel, `onboarding` → `email_queue`, nhập Excel nhiều nơi →
`assets_xlsx.rs`.

### Tầng 2 — DỰNG THẬT (ít hơn tưởng nhiều)

| Việc | Tài liệu |
|---|---|
| **Sổ tiền** của Expense: bộ hồ sơ (cây), khoản tiền ra, hoá đơn nhiều-hạng-mục, trả trước, định kỳ | [DOI-CHIEU-EXPENSE.md](DOI-CHIEU-EXPENSE.md) |
| ⭐ **Nối bộ đếm `unpaid` của KPI vào chấm công** — luật `demoteUnpaidDays: 5` (tụt hạng nếu nghỉ không lương ≥ 5 ngày) hiện **phụ thuộc người nhập tay**: [`kpi.rs:392`](../../crates/platform-web/src/kpi.rs#L392) cộng `unpaid` **chỉ từ `violations`**, không có đường nào từ `attendance` (nơi đã có sẵn `absent` và `units_absent`). **Hệ thống biết ai nghỉ, nhưng luật tụt hạng không đọc.** Việc nhỏ, ảnh hưởng thật đến xếp loại cả năm của người ta | [DOI-CHIEU-SCHEDULE.md](DOI-CHIEU-SCHEDULE.md) §7 |
| **Lương theo giờ** trong `payroll` (ta chỉ có hệ số + bậc) — cần cho bảo vệ, tạp vụ hợp đồng | [DOI-CHIEU-OVERTIME-HOURLY.md](DOI-CHIEU-OVERTIME-HOURLY.md) |
| ~~**Tầng vận hành cho Quy trình** (Base Process)~~ — ⚠️ **MỤC NÀY SAI, đã bị bác bỏ bằng mã.** Tầng đó **đã có**: `auto_jump` tự chuyển bước theo điều kiện, `norm_cond_tree` điều kiện có nhóm VÀ/HOẬC, `config.sla_rules` hạn theo điều kiện, `config.checklist`, `config.require_sign`, `email_rules` 4 sự kiện. Thay bằng mục dưới | [DOI-CHIEU-SERVICE-PROCESS.md](DOI-CHIEU-SERVICE-PROCESS.md) |
| ~~**Hành động `workflow` của `automation` chưa chạy được ở bản Rust**~~ — **ĐÃ VÁ 29/12/2026**, xem [VA-LECH-AUTOMATION-WORKFLOW.md](VA-LECH-AUTOMATION-WORKFLOW.md). Cổng đối chiếu: automation **107 đạt / 0 lỗi** (nền 88, thêm 19 phép thử mới). **Còn nợ** webhook HTTPS (reqwest chưa bật TLS) — việc hạ tầng, không phải việc của `automation`. |
| **Đề xuất "direct"**, trạng thái đóng/mở kênh, SLA vòng tuyển, gộp bản ghi trùng, nguồn ứng viên | [RA-LAI-DANH-SACH-TA-THIEU.md](RA-LAI-DANH-SACH-TA-THIEU.md) |
| **Đơn ứng tuyển công khai** — chạm PII, phải thiết kế phân quyền trước | nt |

### Tầng 3 — KHÔNG LÀM

11 phân hệ, **111 bài**, là nghiệp vụ doanh nghiệp thuần: Finance (Kho bạc/TABMIS lo), Income
(đơn bán hàng, KiotViet), PIT (hệ thống thuế lo; `payroll` đã có `THUE_TNCN`), Reward (quỹ thưởng +
nhà cung cấp quà), Square (Point/Gold), BankFeeds, Referral, Run, Xspace, VSS.
**Làm chúng không đưa ta gần cơ quan nào hơn.**

> **Vì sao câu "còn bao nhiêu % nữa mới bằng Base" gây hiểu nhầm:** một phần ba số bài còn lại
> **không phải đích đến**, và phần lớn số còn lại là **nối, không phải dựng**. Đếm bài hướng dẫn
> không đo được khối lượng.

---

## 4. Phase đề nghị

**Phase A — Nền đa đơn vị** *(đề nghị làm trước, và làm một mình)*
Bảng đơn vị · cột đơn vị trên các bảng dữ liệu · lọc theo đơn vị ở hai lớp kiểm quyền ·
gỡ `kpi_data.json` khỏi `include_str!`.
*Vì sao trước:* nó chặn mọi thứ khác, và **càng để lâu càng đắt** — mỗi bảng mới thêm vào là một
bảng nữa phải sửa sau. Phải làm một mình vì chạm `migrate.rs` và tầng lõi (lane Nền).

**Phase B — Thu hoạch tầng 1**
Các việc "nối và đổi cha" ở mục 3. Rẻ, nhiều, và chia được cho nhiều phiên song song vì mỗi việc
chạm ít tệp. Làm sau Phase A để không phải sửa hai lần.

**Phase C — Dựng tầng 2 theo việc thật của Ban**
Thứ tự đề nghị: ~~hành động `workflow` cho `automation`~~ (**xong 29/12/2026**) → **Expense (sổ tiền) → lương theo giờ → Test đổi cha**.
Xếp theo tần suất Ban dùng, không theo số bài Base.

**Không làm:** tầng 3.

---

## 5. Thứ HCTH phải quyết, tôi không tự quyết

1. **Đích là gì?** Phục vụ riêng Ban Bình Quới, hay bán cho cơ quan khác? — **Nếu chỉ phục vụ Ban
   thì Phase A gần như không cần**, và toàn bộ phân tích này đổi thứ tự.
2. **`expense` là phân hệ riêng, hay một `req_types` chuyên biệt + sổ tiền?** Theo mã hiện có,
   phương án hai rẻ hơn nhiều.
3. **`pr_advances` mở rộng thành tạm ứng chung, hay giữ riêng cho lương?** Đụng vòng khấu trừ kỳ
   lương đang chạy đúng.
4. **Sự kiện của `recruit`, `news`, `onboarding` có đưa vào `automation.rs` không?** Cả ba đều phát
   sự kiện mà động cơ tự động hoá không nhận — nên quyết **một lần cho cả ba**.

---

## 6. Hai phân hệ đang đo, sẽ bổ sung

**Base Service (47) + Process (15)** đã đo xong — xem [DOI-CHIEU-SERVICE-PROCESS.md](DOI-CHIEU-SERVICE-PROCESS.md). **Nó bác bỏ một mục tầng 2 của bản này** (xem dấu ⚠️ ở mục 3) và phát hiện thêm: **bốn** bản công thức chứ không phải hai — `requests/fields.rs:288` và `workflow/kit.rs:115` **trùng khít 10 hàm**, là hai bản sao của cùng một động cơ.

**Base Schedule (72 bài)** đã đo xong — [DOI-CHIEU-SCHEDULE.md](DOI-CHIEU-SCHEDULE.md). Nó **đính chính sáu dòng** trong `DOI-CHIEU-CHAM-CONG.md` (tệp của chính phiên đó) và tìm ra mục ⭐ ở bảng tầng 2 trên. **45/45 phân hệ Base đã chạm đủ; kết luận ở mục 2 không đổi.**
Chúng có thể đổi thứ tự trong Phase C, **không đổi kết luận ở mục 2**.
