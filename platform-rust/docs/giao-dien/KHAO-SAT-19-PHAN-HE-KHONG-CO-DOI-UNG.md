# Khảo sát 19 phân hệ Base ta KHÔNG có đối ứng — "còn bán được gì"

> **Nguồn:** mục lục 19 tệp `references/modules/base-*.md` của skill `base-assistant` (338 bài).
>
> **Đây KHÔNG phải tài liệu đối chiếu.** 17 tệp `DOI-CHIEU-*.md` so *chức năng với chức năng* vì hai
> bên đều có. Ở đây ta **không có gì để so** — nên câu hỏi đúng không phải *"ta thiếu gì"* mà là
> **"cơ quan nhà nước có cần cái nào không"**. Trả lời sai câu hỏi thì 338 bài này thành 338 việc ảo.
>
> **Cách đo:** chỉ đọc mục lục, không đọc từng bài. Đủ để xếp nhóm, **không đủ** để ước lượng công
> sức — mục nào HCTH chọn thì mới đo sâu phân hệ đó.

---

## ⚠️ ĐÃ ĐÍNH CHÍNH — đọc trước

Bản đầu của tệp này có **hai câu sai** về phía CloneBase (dòng Schedule và dòng Overtime): tôi viết là ta không có phân ca và không có đề xuất tăng ca. **Ta có cả hai.** Nguyên nhân: tôi `grep` theo tên **cột** nên không ra gì, trong khi chúng là **tên BẢNG** (`att_shifts`, `att_schedules`, `att_swaps`, `att_overtime`, `to_comp_grants`). Đã sửa tại chỗ trong bảng bên dưới; chi tiết ở [DOI-CHIEU-OVERTIME-HOURLY.md](DOI-CHIEU-OVERTIME-HOURLY.md) mục 0.

**Các số đếm và cách xếp nhóm không đổi** — Schedule và Overtime vẫn thuộc nhóm A (cơ quan có việc dùng), nhưng **khoảng cách nhỏ hơn nhiều** so với như tệp này ban đầu mô tả.

---

## 1. Kết luận trước

Trong 19 phân hệ: **8 phân hệ cơ quan THẬT SỰ có việc dùng** (227/338 bài), **11 phân hệ là nghiệp vụ
doanh nghiệp thuần** (111/338 bài). Tức **phần lớn số bài nằm ở nhóm đáng cân nhắc**, không phải
nhóm bỏ đi — ngược với dự đoán ban đầu của tôi.

---

## 2. Nhóm A — cơ quan CÓ việc dùng (8 phân hệ, 227 bài)

| Phân hệ | Bài | Vì sao cơ quan cần | Ta có gì gần |
|---|---:|---|---|
| **Schedule** | **71** | **Ca làm việc.** Xem mục 3 bên dưới — chính mã của ta chứng minh điều này | ⚠️ **CÂU NÀY SAI, đã đính chính** — ta **CÓ** phân ca: `att_shifts` (mẫu ca), `att_schedules` (nháp→công bố), `att_swaps` (đổi ca). Xem [DOI-CHIEU-OVERTIME-HOURLY.md](DOI-CHIEU-OVERTIME-HOURLY.md) mục 0 |
| **Service** | **47** | Phiếu dịch vụ nội bộ có **khối webhook vào/ra** và **chọn người duyệt từ bảng dữ liệu** — gần với **bộ phận một cửa** | `requests` (đề xuất) khác bài toán |
| **Expense** | **29** | **Tạm ứng và thanh toán, bộ hồ sơ, mẫu in bộ hồ sơ.** Ban QLDA làm việc này liên tục | Không có |
| **Overtime** | **25** | Làm thêm giờ có **nhóm chính sách** và luồng duyệt | ⚠️ **CÂU NÀY SAI, đã đính chính** — ta **CÓ** `att_overtime` đầy đủ, có cả `comp_mode` (trả tiền hay nghỉ bù), `night_hours`, và `to_comp_grants` có hạn dùng |
| **Process** | **16** | **Tầng vận hành cho Quy trình**: tự chuyển tiếp nhiệm vụ khi quá hạn, báo quản trị khi bước thực thi lỗi | Có `workflow` nhưng **chưa có lớp này** |
| **Hourly** | **12** | Lương theo giờ cho lao động hợp đồng — đi kèm Schedule | `payroll` theo hệ số, không theo giờ |
| **Test** | **9** | **Thi trắc nghiệm có ngân hàng câu hỏi và phiên thi.** Cơ quan có **thi tuyển và thi nâng ngạch** | `recruit` có hội đồng chấm, **không có phần thi** |
| **Knowledge** | **7** | Kho tri thức **có duyệt tài liệu** và thư mục phân cấp | `drive_docs` có phiên bản, **không có luồng duyệt** |
| **Case** | **6** | **Cuộc kiểm tra LẶP LẠI** + loại vi phạm có trường tùy chỉnh. Kiểm tra định kỳ là nghiệp vụ cơ quan | `kpi_violations` là vi phạm *nhân sự*, khác "cuộc kiểm tra" |

*(Case và Knowledge đều 6–7 bài nhưng giải quyết đúng một nghiệp vụ cơ quan có thật, nên để nhóm A.)*

### Ba mục đáng chú ý nhất trong nhóm A

1. **Process (16 bài) — ta có Quy trình nhưng thiếu tầng vận hành của nó.** Base tách riêng việc
   *"bước thực thi bị lỗi thì báo ai"* và *"quá hạn thì tự chuyển tiếp cho ai"*. Ta có `wf_visits`,
   `wf_steps`, nhưng chưa có cơ chế tự xử lý khi bước tắc. Đây **không phải phân hệ mới** — là phần
   còn thiếu của phân hệ ta đã có.
2. **Test (9 bài) — nối thẳng vào `recruit`.** Ta đã dựng hội đồng chấm, phiếu điểm, ba kiểu chấm
   điểm, điểm ưu tiên — nhưng **không có chỗ tổ chức bài thi**. Với thi tuyển công chức thì đó là
   khâu giữa bị hổng.
3. **Expense (29 bài) — nghiệp vụ Ban làm nhiều nhất mà ta không có dòng mã nào.**

---

## 3. ⚠️ Chính mã của ta bác bỏ dự đoán của tôi về Schedule

Tôi định xếp **Base Schedule (71 bài — phân hệ ĐỒ SỘ NHẤT của Base)** vào nhóm "doanh nghiệp thuần",
với lý do quen thuộc: *cơ quan hành chính giờ giấc cố định, không cần phân ca*.

Rồi nhớ ra thứ vừa đọc hôm nay trong `kpi_data.json`: bộ biểu mẫu đánh giá của Ban có

```
1A_LD · 1A_CM · 1B_LX · 1B_BV · 1B_TV · 1B_KHAC
```

`1B_LX` = **lái xe**. `1B_BV` = **bảo vệ**. `1B_TV` = **tạp vụ**.

**Quy chế đánh giá của chính Ban chứng minh Ban có người làm ca.** Bảo vệ trực đêm, lái xe đi công
tác ngoài giờ — đó đúng là bài toán Base Schedule giải: ca mẫu, khung thời gian, người phân ca, địa
điểm, chu kỳ tính công, giới hạn giờ tăng ca.

Và `kpi_data.json` còn có luật `demoteUnpaidDays`, `demoteFlagAbsences` — **tụt hạng theo ngày nghỉ
không lương và ngày nghỉ bị gắn cờ**. Muốn chạy đúng mấy luật đó cho người làm ca thì phải biết
**ca nào là ca của họ** — thứ `att_*` hiện không biết.

> **Bài học, cùng loại với sáu lỗi đã ghi:** tôi suýt loại một phân hệ 71 bài bằng **suy đoán về
> tính chất cơ quan**, trong khi **dữ liệu của chính cơ quan đó** đã nằm trong kho và nói ngược lại.
> Quy tắc 3 (*"đọc khai báo của CloneBase trước khi viết bất kỳ câu nào"*) hóa ra áp dụng được cho
> cả câu hỏi về Base, không chỉ câu hỏi về ta.

---

## 4. Nhóm B — nghiệp vụ doanh nghiệp thuần (11 phân hệ, 111 bài)

| Phân hệ | Bài | Vì sao cơ quan không dùng |
|---|---:|---|
| **Finance** | 32 | Kế toán doanh nghiệp: công nợ, hàng hóa dịch vụ, số dư tiền mặt. Cơ quan dùng hệ thống **Kho bạc / TABMIS** |
| **Xspace** | 19 | Ghi chú cá nhân, ghim ứng dụng — tiện ích, không phải nghiệp vụ |
| **PIT** | 17 | Quyết toán thuế TNCN — cơ quan làm qua **hệ thống thuế của Tổng cục**, `payroll` đã có hàm `THUE_TNCN` để tính |
| **Income** | 15 | Đơn bán hàng, tích hợp **KiotViet** — cơ quan không bán hàng |
| **Reward** | 14 | Quỹ thưởng + **nhà cung cấp quà**. Cơ quan có khen thưởng nhưng **theo quy chế thi đua**, không theo quỹ/nhà cung cấp |
| **Square** | 11 | Hỏi đáp nội bộ có **Point/Gold và bảng xếp hạng** — gamification |
| **Test** | — | *(đã chuyển sang nhóm A)* |
| **BankFeeds** | 4 | Quét tin nhắn ngân hàng → chatbot |
| **Referral** | 2 | Giới thiệu ứng viên nội bộ — cơ quan tuyển theo **thi tuyển công khai** |
| **Run** | 2 | Giải chạy nội bộ |
| **VSS** | 1 | Chỉ là **tích hợp EFY** cho BHXH. Nghiệp vụ BHXH thì cơ quan CÓ cần, nhưng 1 bài này không phải nghiệp vụ — chỉ là đường nối sang bên thứ ba |

**Tổng nhóm B: 111 bài.** Đây là phần trả lời dứt khoát cho câu *"còn bao nhiêu % nữa mới bằng Base"*:
**khoảng một phần ba số bài còn lại không phải là đích đến** — làm chúng không đưa ta gần cơ quan nào
hơn.

---

## 4b. ⚠️ RÀ LẠI NHÓM B BẬ NG MÃ — ba mục tôi nói hụt

Bảng nhóm B ở mục 4 được xếp bằng **suy luận về nhu cầu cơ quan**, không phải bằng đọc mã. Đó đúng cái lỗi đã mắc tám lần trong ngày. Rà lại cả 11 phân hệ thì **ba mục phải sửa** — cách xếp nhóm vẫn đúng, nhưng **ta đã có sẵn nhiều hơn tôi viết**:

| Phân hệ | Tôi viết | Thực tế trong kho |
|---|---|---|
| **Square** (11 bài) | *"Hỏi đáp có Point/Gold và bảng xếp hạng — gamification"*, gạt đi | **ĐÃ DỰNG RỒI**: `news_qa_topics` (có **`expert_ids`** — chuyên gia theo chủ đề), **`news_answer_votes`** (bỏ phiếu cho câu trả lời), **`news_points`** (`delta`, `reason`, `post_id` — **sổ điểm thật**). Đây là mục **nói hụt nặng nhất** |
| **Reward** (14 bài) | *"cơ quan khen thưởng theo quy chế thi đua, không theo quỹ/nhà cung cấp"* | Đúng về chất, **nhưng ta đã có `hrm_rewards`**: `kind`, `date`, **`decision_no`** (số quyết định), `form` (hình thức), `reason`, `level` (cấp khen), `decision_id` nối sang quyết định nhân sự. Tức **khen thưởng theo quyết định** — đúng cách của nền công vụ |
| **PIT** (17 bài) | *"cơ quan làm qua hệ thống thuế; `payroll` đã có `THUE_TNCN`"* | Còn hơn thế: **`pr_tax_settlements`** có `year`, `user_id`, **`authorized`** + `authorized_by/at` (**uỷ quyền quyết toán**), **`self_registered`** (tự quyết toán), `UNIQUE (year, user_id)` — đúng sổ sách Base PIT giữ |

**Tám mục còn lại đúng như đã viết** — kís không tìm thấy đối ứng nào trong kho cho Finance, Income, BankFeeds, Referral, Run, Xspace, VSS (`note|pin|bookmark` chỉ ra `ipm_period_notes` và `mt_notes`, đều là ghi chú của phân hệ khác, không phải sổ tay cá nhân kiểu Xspace).

> **Bài học, lần thứ chín trong ngày:** xếp một phân hệ vào *"không cần"* bằng suy luận cũng là **một kết luận về CloneBase**, nên nó cũng phải qua quy tắc 3. Tôi gạt Square là *"gamification"* trong khi **ta đã có sổ điểm, phiếu bầu câu trả lời và chuyên gia theo chủ đề**.

---

## 5. Phát hiện lớn nhất không nằm trong 19 phân hệ nào

Trong lúc khảo sát tôi đọc hai tệp nền của Base (`platform.md` 8 bài, `webhook.md` 6 bài) để tìm
**mô hình đa tổ chức**. **Không có.** Tài liệu nền của Base không nói gì về nhiều cơ quan trong một
hệ thống — vì **Base bán mỗi doanh nghiệp một bản riêng**.

Phiên đo Lark kết luận y hệt cho Lark, có dẫn nguồn
([DOI-CHIEU-LARK.md §7](DOI-CHIEU-LARK.md)): Lark có **tenant** (một tenant = một tổ chức, dữ liệu
tách hoàn toàn) và nối hai tổ chức bằng **Trusted Party**, nhưng quan hệ là **một–một, ngang hàng,
không có cây, không có tổ chức mẹ, KHÔNG CÓ ADMIN TỔNG**.

**Vậy mô hình HCTH đã chốt — admin tổng phân cấp, mỗi cơ quan một admin toàn quyền trong dữ liệu của
mình và không thấy gì của cơ quan khác — KHÔNG MUA ĐƯỢC TỪ CẢ BASE LẪN LARK.**

Và kiểm trong kho thì:

```
bảng tenant / org / agency / unit  →  KHÔNG CÓ
cột tenant_id / org_id / agency_id →  KHÔNG CÓ (không bảng nào)
```

Đã có hai tài liệu quyết định (`QUYET-DINH-DA-DON-VI.md`, `CAI-BAN-DA-DON-VI.md`) nhưng **chưa có một
dòng mã nào**. Cộng với phát hiện hôm nay ở `kpi` — **quy chế của một đơn vị đang được biên dịch vào
tệp nhị phân** — thì bức tranh rõ:

> **Thứ chặn việc bán cho cơ quan khác không nằm trong 338 bài này.** Nó nằm ở chỗ nền: chưa có khái
> niệm đơn vị trong CSDL, và quy chế của Ban này đang nằm trong `include_str!`.
> Làm hết 227 bài nhóm A mà không làm chỗ đó thì vẫn **không bán được cho ai**.

---

## 6. Việc tiếp (ghi nhận — HCTH quyết, tôi không tự khởi động)

Ba việc dưới đây **chạm `migrate.rs` và tầng lõi**, nên theo lệnh thường trực tôi **ghi lại để người
quyết**, không tự làm:

- [ ] **Nền đa đơn vị** — bảng đơn vị + cột đơn vị trên các bảng dữ liệu + lọc theo đơn vị ở tầng
      kiểm quyền. Đây là việc **chặn mọi việc còn lại** nếu đích là bán ra ngoài.
- [ ] **Gỡ `kpi_data.json` khỏi `include_str!`** — nạp theo đơn vị, giữ tệp hiện tại làm bộ mặc định.
      Rẻ hơn vẻ ngoài (xem [DOI-CHIEU-REVIEW-KPI.md](DOI-CHIEU-REVIEW-KPI.md) mục 3).
- [ ] **Tầng vận hành cho Quy trình** (Base Process, 16 bài) — tự chuyển tiếp khi quá hạn, báo khi
      bước lỗi. Là phần thiếu của phân hệ ta đã có, không phải phân hệ mới.

Và nếu HCTH muốn đo sâu một phân hệ nhóm A, thứ tự tôi đề nghị theo **việc thật của Ban**:
**Expense → Schedule → Process → Test**.
