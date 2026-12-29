# Chỉ mục đối chiếu Base / Lark ↔ CloneBase

> Cập nhật 29/12/2026. **Đọc tệp này trước** khi mở bất cứ tài liệu đối chiếu nào.
> Đã **chạm đủ 45/45 phân hệ Base** + **Lark**: **31 phân hệ đo sâu** (có trích dẫn `file:line` hai chiều), **14 phân hệ khảo sát và rà lại bằng mã**. Mỗi dòng dưới đây dẫn thẳng tới tài liệu và nói kết luận
> một câu.

---

## Đo sâu phần Base ta KHÔNG có đối ứng (nhóm A)

| Phân hệ | Tệp | Một câu |
|---|---|---|
| **Chi phí** (Base Expense, 29 bài) | [DOI-CHIEU-EXPENSE.md](DOI-CHIEU-EXPENSE.md) | Nghiệp vụ Ban làm nhiều nhất. Nhìn mục lục thì tưởng phải dựng từ đầu; đọc mã thì **phần đắt nhất đã có sẵn ở `req_*`** (loại có trường tùy chỉnh, người duyệt có điều kiện, số hiệu chứng từ tự sinh, mẫu in). Chỗ hở thật là **sổ tiền**. Ta còn có thứ Base không: `pr_advances.deducted_period_id` — **khấu trừ tạm ứng thẳng vào kỳ lương** |
| **Thi · Tri thức · Vi phạm** (Test 9 + Knowledge 7 + Case 6) | [DOI-CHIEU-TEST-KNOWLEDGE-CASE.md](DOI-CHIEU-TEST-KNOWLEDGE-CASE.md) | **Cả ba đều đã có sẵn trong kho, dưới tên phân hệ khác**: động cơ thi ở `tr_quizzes` (trộn đề, `draw_count` rút ngẫu nhiên, giới hạn giờ/lượt, ngưỡng đạt) nhưng **gắn vào khoá học**; kho tri thức ở `news_kb_*` + `news_library` (có cả **xác nhận đã đọc**, Base không nhắc) nhưng **thiếu cổng duyệt**; cuộc kiểm tra ở `ast_audits` (có đoàn, phạm vi, kết luận) nhưng **không có chu kỳ lặp**. Việc thật là **đổi cha và nối**, không phải dựng mới |
| **Tăng ca · Làm theo giờ** (Overtime 25 + Hourly 12) | [DOI-CHIEU-OVERTIME-HOURLY.md](DOI-CHIEU-OVERTIME-HOURLY.md) | ⚠️ **Tệp này đính chính hai câu sai của chính tôi trong bản khảo sát.** Ta **CÓ** phân ca (`att_shifts` có `work_units`/`late_grace`, `att_schedules` nháp→công bố, `att_swaps` đổi ca, `att_open_shifts` ca trống) và **CÓ** tăng ca đầy đủ (`att_overtime` có `comp_mode` trả tiền-hay-nghỉ-bù, `night_hours`, đăng ký-vs-thực tế; `to_comp_grants` nghỉ bù **có hạn dùng**). Chỗ hở thật còn lại: **lương theo giờ** trong `payroll` |

---

## Một mục treo đã đóng: `hrm` có che nhóm trường nhạy cảm không?

**Có, và đúng lệnh thường trực số 2.** Kiểm 29/12/2026:

- Nhóm `sensitive` trong `FIELDS` ([`hrm.rs:139–145`](../../crates/platform-web/src/hrm.rs#L139)): `id_number` (CCCD), `id_issue_date`, `id_issue_place`, `social_insurance_no` (BHXH), `tax_code`, `bank_account`, `bank_name`.
- [`hrm.rs:506`](../../crates/platform-web/src/hrm.rs#L506): `has_sensitive` = `u.perms.iter().any(|p| p == PERM_MANAGE)` — **so khớp chuỗi CHÍNH XÁC** với `"hrm.manage"`, nên quyền `*` **KHÔNG thoả**. Admin tổng không tự thấy CCCD / BHXH / số tài khoản.
- [`hrm.rs:513`](../../crates/platform-web/src/hrm.rs#L513): `can_view_sensitive` = chính chủ **hoặc** người giữ `hrm.manage`.
- `strip_sensitive` áp ở cả danh sách ([`:1840`](../../crates/platform-web/src/hrm.rs#L1840)) và hồ sơ lẻ ([`:1859`](../../crates/platform-web/src/hrm.rs#L1859)).

Ghi chú treo trước đây nói về `salary_input` / `legal_input` / `education_input` / `work_input` / `relation_input` — **những tên này không tồn tại ở đâu trong kho**. Cơ chế thật mang tên khác (`sensitive`), và chặt hơn: không phải năm công tắc mặc định tắt, mà là một nhóm trường với cổng riêng không nhận `*`.

---

## Khảo sát phần Base ta KHÔNG có đối ứng

[KHAO-SAT-19-PHAN-HE-KHONG-CO-DOI-UNG.md](KHAO-SAT-19-PHAN-HE-KHONG-CO-DOI-UNG.md) — 19 phân hệ, 338 bài. **Không phải tài liệu đối chiếu**: hai bên không có gì để so, nên câu hỏi là *"cơ quan có cần không"*. **8 phân hệ (227 bài) cơ quan thật sự có việc dùng**, 11 phân hệ (111 bài) là nghiệp vụ doanh nghiệp thuần. Trong đó: chính `kpi_data.json` của ta (biểu mẫu `1B_LX` lái xe, `1B_BV` bảo vệ) **bác bỏ** dự đoán rằng cơ quan không cần phân ca. Và **thứ chặn việc bán ra ngoài không nằm trong 338 bài này** — nó nằm ở chỗ nền: kho **chưa có bảng đơn vị hay cột `tenant_id` nào**, và cả Base lẫn Lark **đều không bán mô hình admin tổng phân cấp** mà HCTH đã chốt.

---

## 1. Đọc theo thứ tự này nếu mới vào

| Thứ tự | Tệp | Vì sao đọc |
|---|---|---|
| 1 | [KET-LUAN-BASE-LA-CAI-KHUON.md](KET-LUAN-BASE-LA-CAI-KHUON.md) | **Kết luận trùm**: Base là *cái khuôn* để khách tự dựng; CloneBase là nghiệp vụ dựng sẵn cho một ngành |
| 2 | [RA-LAI-DANH-SACH-TA-THIEU.md](RA-LAI-DANH-SACH-TA-THIEU.md) | **Danh sách việc đáng tin duy nhất** — đã rà từng mục bằng mã, sau khi 6 mục cũ hoá ra sai |
| 3 | [DOI-CHIEU-LARK.md](DOI-CHIEU-LARK.md) | Bốn phân hệ **không mua được của Lark lẫn Base** — chỗ CloneBase không thể thay thế |

---

## 2. Từng phân hệ

### Nhóm "khớp Base sát, ta còn đi xa hơn ở phần luật"

| Phân hệ | Tệp | Một câu |
|---|---|---|
| **Tin nội bộ** ↔ `news` | [DOI-CHIEU-INSIDE.md](DOI-CHIEU-INSIDE.md) | **Khớp sát nhất trong 14 phân hệ**, gần như một-một. Ta thêm cơ sở tri thức có phiên bản + bắt xác nhận đã đọc. **Sửa mục thiếu số 1 của tôi: tầng bình luận đã xong cả dữ liệu lẫn giao diện, 26 màn** |
| **Lương** ↔ `payroll` | [DOI-CHIEU-PAYROLL.md](DOI-CHIEU-PAYROLL.md) | **Ví dụ tốt nhất trong cả kho cho "cái bàn đa năng"**: khuôn (mẫu + cột tự đặt + công thức + nguồn) **với phần luật lắp sẵn** (hệ số, bậc, phụ cấp, thâm niên vượt khung, `THUE_TNCN`). **Sửa kết luận sai của tôi về động cơ công thức** |
| **Mục tiêu** ↔ `goals` | [DOI-CHIEU-GOAL.md](DOI-CHIEU-GOAL.md) | 17 khác biệt thật, 11 mục ta có mà Base không. Base định danh bằng **mã**, ta bằng **id** |

### Nhóm "ta đổ sẵn luật của MỘT đơn vị" — đọc kỹ nếu muốn bán ra ngoài

| Phân hệ | Tệp | Một câu |
|---|---|---|
| **Đánh giá** ↔ `kpi` | [DOI-CHIEU-REVIEW-KPI.md](DOI-CHIEU-REVIEW-KPI.md) | **Phân hệ gắn chặt nhất vào MỘT tổ chức trong cả kho.** Các **núm vặn** (ngưỡng, trần, trọng số, ma trận) chỉnh được lúc chạy qua `kpi.ext_config`; nhưng **bộ tiêu chí 50 mục và 6 biểu mẫu 1A/1B của Quyết định 09/2026 đang được BIÊN DỊCH vào tệp nhị phân** (`include_str!`). Đây **chính là chỗ chặn** việc bán cho cơ quan khác — và khoảng cách ngắn hơn vẻ ngoài |

---

### Nhóm "hai bài toán khác nhau"

| Phân hệ | Tệp | Một câu |
|---|---|---|
| **Tuyển dụng** ↔ `recruit` | [DOI-CHIEU-E-HIRING.md](DOI-CHIEU-E-HIRING.md) | **Không phải hai bản của một thứ**: Base chạy *phễu doanh nghiệp* (talent pool là trung tâm), ta chạy *thủ tục thi tuyển công chức* (hội đồng, điểm ưu tiên, quyết định công nhận). Bằng chứng: `rc_candidates.campaign_id NOT NULL` |
| **Chấm công** ↔ `attendance`+`timeoff` | [DOI-CHIEU-CHAM-CONG.md](DOI-CHIEU-CHAM-CONG.md) | Ba phân hệ Base → hai của ta. Base bán *khuôn để khách tự dựng chính sách*; ta **đổ sẵn đúng luật** (BLLĐ 2019 Đ.113–115, Luật BHXH, phép năm 12 ngày + 1 ngày mỗi 5 năm thâm niên) |
| **Phân ca** ↔ `att_*` | [DOI-CHIEU-SCHEDULE.md](DOI-CHIEU-SCHEDULE.md) | **Phân hệ đồ sộ nhất của Base, 72 bài** — và là API giàu nhất cụm chấm công (16 đường): khóa trả về của `daypoint/list` chính là **biến do khách tự đặt** (`lich_bep`, `phu_cap_com`), nên Base **không có hợp đồng dữ liệu cho số công**. Ta **có** khái niệm ca thật (hình học ca, dung sai theo ca, ca trực 24 giờ ăn 2 công) — thiếu là **CHIỀU**: một ca của ta là *người × ngày*, của Base là *người × ngày × thứ tự ca × vai trò × địa điểm × loại ca × trường tùy chỉnh*. ⚠️ **Đính chính SÁU dòng của chính tôi trong DOI-CHIEU-CHAM-CONG.md** — đúng cái bẫy mà tệp đó đã tự cảnh báo ở Quy tắc 6 |
| **Tài sản** ↔ `assets` | [DOI-CHIEU-ASSET.md](DOI-CHIEU-ASSET.md) | **Phản đề của `payroll`**: Base bán *cái máy để khách tự dựng nghiệp vụ* (tự tạo trạng thái, tự tạo hành động có điều kiện + tác động, tự nạp mẫu in .docx); ta dựng sẵn **6 nghiệp vụ, 6 trạng thái, 6 mẫu biên bản đúng thể thức hành chính rồi đóng cửa** — với cơ quan thì đóng là đúng. Ta hơn ở **số quyết định thanh lý, cột Chênh lệch ở biên bản kiểm kê, nguồn hình thành, chốt hao mòn có khóa**; thiếu thật ở **trường tùy biến theo loại** và **linh kiện/tồn kho theo số lượng**. **5 mục tôi tưởng thiếu hoá ra có** — lần này do *tin danh sách tệp được giao thay vì `ls` thư mục* (8 tệp `assets*.rs`, đề bài chỉ nêu 4) |
| **Công việc** ↔ `tasks` | [DOI-CHIEU-WEWORK.md](DOI-CHIEU-WEWORK.md) | **Phân hệ nặng nhất của Base, 93 bài** — và là nơi *cái khuôn* lộ rõ nhất: khách tự dựng môi trường, cây việc 10 cấp, 13 kiểu trường có công thức, chục công tắc phân quyền, 10 dashboard |
| **Tài liệu + Hội nhập** ↔ `drive`, `onboarding` | [DOI-CHIEU-DRIVE-ONBOARD.md](DOI-CHIEU-DRIVE-ONBOARD.md) | Base Drive **chỉ có 6 bài** — mỏng thật, cả hai nguồn đều nói thế; ta có 10 bảng. Onboard: ta có thêm **thôi việc** và **thử việc có nhắc hạn**, thiếu mẫu email và trường tùy chỉnh theo quy trình |
| **Tin nhắn + Ký số** ↔ `chat` + `esign` | [DOI-CHIEU-CHAT-KYSO.md](DOI-CHIEU-CHAT-KYSO.md) | Base **không công bố API công khai** cho cả hai — chỉ đo được bằng 50 bài hướng dẫn. Base Sign bán tích hợp **bảy CA thương mại**, ta làm chữ ký nội bộ + hạ tầng xác minh (SHA-256, QR, biên bản ký) và còn thiếu **chữ ký số chuyên dùng công vụ + con dấu**; `chat` khớp sát nhưng thiếu video call, `@all`, trạng thái đóng kênh. **Kiểm được ràng buộc `CLAUDE.md`: tệp đang trình ký khoá xoá thật, với mọi người, kể cả thư mục chứa nó** |
| **Văn bản** ↔ `docs` | [DOI-CHIEU-SAN-PHAM-OFFICE.md](DOI-CHIEU-SAN-PHAM-OFFICE.md) | Bản sửa sau khi đọc 32 bài. Base **có** trình ký, SLA, thùng rác, cây thư mục, **theo dõi bản cứng** — thứ ta không có |
| **Đặt chỗ + Cuộc họp** ↔ `booking`+`meetings` | [DOI-CHIEU-BOOKING-MEETING.md](DOI-CHIEU-BOOKING-MEETING.md) | Base để **loại** mở (tài nguyên, mục đích, nhóm họp khách tự dựng) và nội dung trống; ta khoá loại lại (`KINDS` 3+7 cố định) nhưng đổ sẵn **thể thức và thẩm quyền**: số giấy mời/biên bản/thông báo, vai chủ trì – thư ký, chủ trì phê duyệt kết luận, khối ký TL. GIÁM ĐỐC, điểm danh theo quy chế. Chỗ thiếu lớn nhất: **`purpose` là thực thể của Base** (lộ ở `/purpose/list`), ta chỉ có tiêu đề tự do |
| **Dịch vụ + Liên kết** ↔ `requests`+`workflow`+`automation` | [DOI-CHIEU-SERVICE-PROCESS.md](DOI-CHIEU-SERVICE-PROCESS.md) | **Hai phân hệ ta không có đối ứng một-một — nhưng không phải không có gì**: việc của chúng nằm rải trong BA phân hệ đã có. Service = `requests` + `workflow` + **một tầng thứ ba ta không có: ĐỒ THỊ khối** (nhánh song song, khối hợp nhất, dịch vụ lồng dịch vụ, công thức Excel trên DÂY KẾT NỐI gán được người duyệt/người thực hiện/thời hạn); Process = **`automation` của ta**, và là lớp không-mã bọc ngoài chính API công khai của Base. **Giả thuyết ban đầu bị bác bỏ**: nhật ký thực thi + thử lại theo bước + báo quản trị khi lỗi **đã có** (`auto_runs`, `/runs/{id}/retry`, `notify_failure`), tự chuyển bước theo điều kiện **đã có** (`engine.rs:783 auto_jump`). Thiếu thật và hẹp: hành động `workflow` **chưa chạy được ở cổng Rust** (`automation.rs:765`), SLA theo từng người duyệt, tự bỏ qua người duyệt quá hạn. Và **lần đầu đo được một API Base GHI ĐƯỢC** — 9/11 endpoint của Service là endpoint ghi |

### Nhóm "đo API, hở rất ít — đọc kèm cảnh báo"

Các tệp này đo **API công khai**, không đo sản phẩm. API mỏng **không** có nghĩa sản phẩm mỏng.

| Tệp | Kết luận |
|---|---|
| [DOI-CHIEU-API-WORKFLOW.md](DOI-CHIEU-API-WORKFLOW.md) | API Workflow |
| [DOI-CHIEU-API-ACCOUNT.md](DOI-CHIEU-API-ACCOUNT.md) | API Account |
| [DOI-CHIEU-API-REQUEST.md](DOI-CHIEU-API-REQUEST.md) | 9 endpoint. Chỗ thiếu thật: **đề xuất "direct"** (nộp khi chưa cấu hình loại nào) |
| [DOI-CHIEU-API-TABLE.md](DOI-CHIEU-API-TABLE.md) | 3 endpoint. Base Table **mỏng thật** — xác nhận từ cả hai nguồn (7 bài hướng dẫn) |
| ⚠️ [DOI-CHIEU-API-OFFICE.md](DOI-CHIEU-API-OFFICE.md) | **KẾT LUẬN ĐÃ RÚT LẠI** — xem `DOI-CHIEU-SAN-PHAM-OFFICE.md` |
| ⚠️ [DOI-CHIEU-API-HRM.md](DOI-CHIEU-API-HRM.md) | **KẾT LUẬN ĐÃ RÚT LẠI** — Base có động cơ công thức 300 hàm + hệ quyết định nhân sự |

### Nối giữa các phân hệ

| Tệp | Kết luận |
|---|---|
| [DOI-CHIEU-LIEN-APP.md](DOI-CHIEU-LIEN-APP.md) | 17 cặp webhook của Base. Độ phủ **4/17 → 9/17** sau khi thêm hai hành động tạo (phiên `noi-phan-he`, cổng kiểm 88/0) |
| [BON-DONG-CO-CONG-THUC.md](BON-DONG-CO-CONG-THUC.md) | **Bốn** bản công thức ở Rust (ba gốc Node): gộp được `requests` + `workflow`, không gộp `tables`/`payroll`. ⚠️ **Bẫy làm tròn số âm: `−2,5` → `−2` ở `tables`, `−3` ở `payroll`** |

---

## 3. Năm quy tắc đo — rút từ **sáu lần sai thật** trong một ngày

1. Đo **API** để biết hợp đồng dữ liệu.
2. Đọc **tài liệu hướng dẫn** trước khi kết luận về **sản phẩm** — API mỏng ≠ sản phẩm mỏng.
   *(Base Office hở 2 endpoint nhưng có 32 bài và đủ trình ký, SLA, thùng rác.)*
3. Đọc **khai báo mã CloneBase** trước khi viết **bất cứ câu nào** về CloneBase — kể cả câu khen.
   **Không bao giờ kết luận từ số kết quả `grep`.**
4. Tìm **công cụ dựng**, không chỉ tìm trường dữ liệu.
5. Trang tài liệu dựng dần theo lúc cuộn — **một lần đọc trang không phải là đã đọc trang**.
   *(Phiên Goal suýt bỏ sót `okr.team`; phiên Wework lần đầu chỉ thấy 28/33 endpoint.)*

**Quy tắc 3 có một dạng riêng, là nguyên nhân của cả sáu lần sai:** trước khi viết *"phân hệ P thiếu
năng lực N"*, phải hỏi **"N có phải năng lực lõi khoá theo thực thể không?"** CloneBase đặt năng lực
dùng chung ở tầng lõi (`core_comments` phủ 31 loại thực thể, `core_files`, `docx_template` dùng bởi
6 phân hệ, `assets_xlsx`…). Tìm theo tên từng phân hệ thì bao giờ cũng ra "không có".

### Sáu lần sai, để nhớ

| # | Tôi viết | Thực tế |
|---|---|---|
| 1 | *"CloneBase đi trước Base khá xa"* (Office) | Base có trình ký, SLA, thùng rác, theo dõi bản cứng |
| 2 | *"Hai hệ lương khác nhau"* (HRM) | Base có động cơ công thức + hệ quyết định nhân sự |
| 3 | *"Chưa có trường tùy chỉnh ở văn bản/quy trình/đề xuất"* | Cả ba đều có |
| 4 | *"Chỗ hở duy nhất: động cơ công thức"* | `payroll/formula.rs` 810 dòng, AST thật |
| 5 | *"Tầng bài đăng + bình luận vắng ở mọi phân hệ"* — **việc số 1 trình HCTH** | Xong cả dữ liệu lẫn giao diện, **26 màn**, từ migration `0003` |
| 6 | *"Bù chéo bộ hàm là việc rẻ nhất"* | Mỗi động cơ khớp chính xác Node; thêm hàm vào Rust là phá cổng đối chiếu |

**Không lần nào do đo thiếu Base.** Cả sáu đều do chưa biết rõ chính CloneBase.

---

## 4. Còn lại

**~~Base: 31/45 phân hệ chưa đo.~~ ĐÃ CHẠM ĐỦ 45/45** (29/12/2026). Nhưng chúng chia hai loại, và chỉ một loại là "chỗ thiếu":

- **Loại 1 — ta cũng có phân hệ đó** (~8 còn lại): Asset (39 bài), Message (26), Sign (24),
  Booking (21), Review (19), Drive, Meeting, Onboard.
- **Loại 2 — ta không có phân hệ nào tương ứng** (~21): Service (47), Finance (32),
  Expense (29), Xspace (19), PIT, VSS, BankFeeds, Square, Reward, Knowledge, Case,
  Process… **Đây không phải chỗ thiếu**, mà là phân hệ ta chưa làm. Đo chúng trả lời câu
  *"nên bán thêm gì"*, không phải *"ta còn thiếu gì"*.
  > ⚠️ **Schedule (72 bài) và Overtime (25 bài) đã rời khỏi danh sách này.** Cả hai từng bị xếp
  > nhầm vào Loại 2; đo xong thì ta **có** đối ứng — phân ca ở `att_shifts`/`att_schedules`, tăng ca
  > ở `att_overtime`. Xem [DOI-CHIEU-SCHEDULE.md](DOI-CHIEU-SCHEDULE.md) và
  > [DOI-CHIEU-OVERTIME-HOURLY.md](DOI-CHIEU-OVERTIME-HOURLY.md).

**Lark:** đã đo bản đồ ứng dụng con + hai phân hệ sâu (Approval, Attendance).
Phần chưa đo ghi rõ ở [DOI-CHIEU-LARK.md](DOI-CHIEU-LARK.md) §9.

---

## Bản vá sinh ra TỪ việc đo đối chiếu

Đo không chỉ để biết còn thiếu gì; nó còn chỉ ra chỗ **hai bản Rust–Node lệch nhau**, tức chỗ
**chặn việc rút Node**. Mục này ghi những chỗ đã vá, để lần sau không đo lại từ đầu.

| Chỗ lệch | Phiên đo tìm ra | Trạng thái |
|---|---|---|
| Hành động `workflow` của `automation` chỉ chạy ở Node, cổng Rust chặn bằng `unsupported()` | [DOI-CHIEU-SERVICE-PROCESS.md](DOI-CHIEU-SERVICE-PROCESS.md) | **Đã vá 29/12/2026** — [VA-LECH-AUTOMATION-WORKFLOW.md](VA-LECH-AUTOMATION-WORKFLOW.md); cổng automation **107 đạt / 0 lỗi** (nền 88 + 19 phép thử mới) |
| webhook HTTPS ở bản Rust trả 400 (`reqwest` của gateway chưa bật TLS) | cùng phiên trên | **Chưa vá** — việc hạ tầng |
| Bộ đếm `unpaid` của KPI chỉ nhận số liệu nhập tay, không có đường từ `attendance` | [DOI-CHIEU-SCHEDULE.md](DOI-CHIEU-SCHEDULE.md) | **Chưa vá** — cần HCTH quyết trước (xem [PHAN-TICH-PHASE-TIEP-THEO.md](PHAN-TICH-PHASE-TIEP-THEO.md) §5) |

---

## ⭐ MỐC ĐO DUY NHẤT TỪ 29/12/2026

**[BANG-DOI-CHIEU-CUOI.md](BANG-DOI-CHIEU-CUOI.md)** — bảng đối chiếu cuối Base × Lark × CloneBase,
và hướng đi ba trụ rút ra từ nó. Nó **thay thế mọi bảng "còn thiếu bao nhiêu %"** trước đó.
Các tài liệu `DOI-CHIEU-*` ở trên vẫn giữ giá trị **như bằng chứng**, không phải như đích đến.

Ba điều tài liệu đó chốt:

1. **Trục đúng không phải "ai nhiều tính năng hơn"** mà là *chỗ nào dựng sẵn, chỗ nào làm khuôn*.
   Base làm khuôn xuyên suốt; Lark **chia đôi** (dựng sẵn ở nghiệp vụ giống nhau mọi khách, làm
   khuôn ở chỗ hình dạng dữ liệu khác nhau); CloneBase đang dựng sẵn gần như xuyên suốt.
2. **Không sản phẩm nào trên thị trường bán đúng mô hình HCTH mô tả** (admin tổng phân cấp trên
   nhiều cơ quan). Lark cho cách B trong một tenant, cách C bằng nhiều tenant, **không cho cả hai**.
   Đó vừa là rào chắn lớn nhất, vừa là thứ không ai sao chép được.
3. **Khuôn đúng ta ĐÃ CÓ, mới nhân ra 2/29 phân hệ** (`default_config()` + `deep_merge` ở `kpi`,
   `citizen`). Việc còn lại không phải phát minh, mà là nhân khuôn đó ra — và với **cách C** đã
   chốt thì cấu hình theo từng cơ quan **tự khắc có**.
