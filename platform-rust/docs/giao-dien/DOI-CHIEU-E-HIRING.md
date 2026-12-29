# Đối chiếu Tuyển dụng (Base E-Hiring) ↔ CloneBase `recruit`

> **Nguồn:** 88 bài hướng dẫn chính thức Base E-Hiring (skill `base-assistant`,
> `references/modules/base-e-hiring.md`) + mã CloneBase (`0028_recruit.sql`,
> `0703_goi3_recruit_approval.sql`, `recruit.rs`, `recruit/{campaign,plan,approval,overview}.rs`).
>
> **Kết luận ngắn:** đây **không phải hai bản khác nhau của cùng một thứ**. Base E-Hiring giải bài
> toán **tuyển dụng doanh nghiệp** (tin tuyển dụng → jobsite → sàng lọc → phỏng vấn → offer).
> CloneBase `recruit` giải bài toán **thi tuyển / xét tuyển công chức** (kế hoạch định biên → đợt
> tuyển có cơ sở pháp lý → hội đồng chấm → xếp hạng có điểm ưu tiên → quyết định công nhận).
> Hai bài toán chồng nhau ở khúc giữa, khác hẳn ở hai đầu.

---

## 1. Base E-Hiring có gì

**Lõi: tin tuyển dụng (job post).** Mẫu tin tuyển dụng, tạo hàng loạt từ Excel, trạng thái tin,
vị trí công việc, văn phòng làm việc, phòng ban riêng trong Hiring.

**Talent pool — kho ứng viên dùng lại.** Thêm/sửa/xoá talent pool, nhập hàng loạt hồ sơ vào pool
bằng file, **copy ứng viên sang talent pool khác**, **copy ứng viên sang vị trí khác**,
search/filter trong pool. Đây là khái niệm **trung tâm** của Base: ứng viên sống **ngoài** một tin
tuyển dụng cụ thể và được dùng lại.

**Nguồn ứng viên từ bên ngoài.** Tích hợp API với **TopCV, VietnamWorks, ITviec, CareerViet,
JobOkO, Talent Solution**; **Zalo OA**; **Base Loader** (công cụ hút hồ sơ); chuyển tiếp từ
**Outlook** vào E-Hiring; **Đơn ứng tuyển** công khai; gửi ứng viên link tự bổ sung hồ sơ.

**Quy trình tuyển dụng dựng được.** Thiết lập và chỉnh sửa quy trình, **SLA cho từng giai đoạn**,
chuyển nhanh ứng viên sang giai đoạn kế.

**Đánh giá.** Tiêu chí đánh giá (chung + theo từng tin), Form đánh giá, **Mẫu phỏng vấn** +
**ngân hàng câu hỏi phỏng vấn**, bài test gắn vào tin tuyển dụng, **tự động đánh giá bằng AI**,
mẫu in kết quả đánh giá.

**Lịch phỏng vấn.** Tạo lịch gửi ứng viên, hẹn nhiều ứng viên một lượt, sửa giờ, thêm/sửa người
tham gia, nhắc lịch, xuất Excel.

**Thư từ.** Mẫu email tự động (tạo/sửa/xoá), thiết lập email tuyển dụng.

**Loại và chặn.** Lý do từ chối (thiết lập/sửa), lý do loại, **blacklist**, kiểm tra hồ sơ trùng
email/SĐT, **gộp ứng viên trùng**, giới hạn số email trùng trong một tin.

**Đề xuất hai lớp.** *Đề xuất tuyển dụng* (xin chỉ tiêu) và *đề xuất nhận tuyển* (offer), mỗi loại
có **luồng duyệt cài được**; gắn đề xuất tuyển dụng với tin tuyển dụng;
**liên kết đề xuất nhận tuyển → quy trình Onboard**.

**Kế hoạch.** Tạo định biên và kế hoạch tuyển dụng, chốt định biên, chiến dịch tuyển dụng.

**Khác.** Phân quyền thao tác, quyền trích xuất dữ liệu theo tin, quyền xoá tin, chia sẻ ứng viên
cho **thành viên bên ngoài**, nhật ký hoạt động từng hồ sơ, xuất Excel ứng viên.

---

## 2. CloneBase `recruit` có gì

**16 bảng `rc_*`** ([0028_recruit.sql](../../crates/platform-core/migrations/0028_recruit.sql)),
**59 route** ([recruit.rs](../../crates/platform-web/src/recruit.rs)).

| Khối | Bảng / nơi |
|---|---|
| Kế hoạch định biên | `rc_plans`, `rc_plan_items` |
| Đề xuất tuyển dụng | `rc_requests` (`status: pending/approved/rejected/cancelled`, nối `plan_item_id`) |
| Đợt tuyển | `rc_campaigns` — `legal_basis`, `notice_date`, `apply_from/to`, `apply_place`, `result_decision_no`, `status: draft→open→in_progress→finalized→announced→closed` |
| Vị trí trong đợt | `rc_campaign_positions` (`quota`, nối `plan_item_id`, `request_id`) |
| **Hội đồng tuyển dụng** | `rc_council` — `chair / vice_chair / secretary / member` |
| Vòng thi | `rc_rounds` — `scoring: sheet / direct / pass_fail`, `max_score`, `pass_score`, `is_final` |
| Tiêu chí chấm | `rc_criteria` (theo từng vòng) |
| Hồ sơ | `rc_candidates` — `priority_code`, `priority_points`, `total_score`, `rank_no`, `result: passed/not_passed/tie`, `consent`, `anonymized_at`, `onboarding_id` |
| Kết quả vòng | `rc_round_results` (`sheets` = số phiếu chấm) |
| Lịch | `rc_schedules` + `rc_schedule_graders` + `rc_schedule_candidates` (`slot_at`, `invite_status`) |
| Phiếu chấm | `rc_scores` — một phiếu / (ứng viên, vòng, người chấm), `status: draft/submitted` |
| Lý do loại | `rc_reject_reasons` |
| Nhật ký | `rc_history` |

---

## 3. KHÁC BIỆT THẬT

### Base có, CloneBase không có

| # | Thiếu | Base (bằng chứng) | CloneBase |
|---|---|---|---|
| 1 | **Talent pool — kho ứng viên dùng lại** | 6 bài: *"Cách thêm mới Talent pool"*, *"Cách copy ứng viên sang Talent pool khác"*, *"Cách copy ứng viên sang Vị trí khác"* | `rc_candidates.campaign_id INTEGER **NOT NULL**` — hồ sơ **buộc** thuộc một đợt; không có đường chép sang đợt khác (`grep` copy/clone/reuse trên `recruit/*.rs` không ra gì) |
| 2 | **Đơn ứng tuyển công khai** | *"Cách thiết lập Đơn ứng tuyển"*, *"Cách gửi ứng viên link bổ sung thông tin hồ sơ"* | Không route public/apply/portal nào; `rc_candidates.source DEFAULT 'manual'` |
| 3 | **Nối jobsite tuyển dụng** | 6 bài: TopCV, VietnamWorks, ITviec, CareerViet, JobOkO, Talent Solution | Không có |
| 4 | **Blacklist** | *"Cách đưa ứng viên vào blacklist"* | Không có — chỉ có `status: rejected` trong phạm vi một đợt |
| 5 | **Gộp hồ sơ trùng** | *"Cách gộp ứng viên trùng Email/ SĐT trong 1 tin tuyển dụng"* | **Dò** được (xem mục 5.3) nhưng **không gộp** được |
| 6 | **Ngân hàng câu hỏi + mẫu phỏng vấn** | *"Cách thêm Mẫu phỏng vấn"*, *"Cách thêm các Câu hỏi phỏng vấn"* | Chỉ có `rc_criteria` (tiêu chí chấm), không có câu hỏi |
| 7 | **Bài test gắn vào tin** | *"Cách thiết lập bài test cho Tin tuyển dụng"* | Không có (`rc_rounds.kind` có nhưng không nối phân hệ `training`) |
| 8 | **Chấm ứng viên bằng AI** | *"Tự động đánh giá ứng viên bằng AI"* | Không có |
| 9 | **SLA từng giai đoạn** | *"Cài đặt thời hạn (SLA) cho từng giai đoạn trong Quy trình"* | `rc_rounds` không có cột hạn |
| 10 | **Chia sẻ ứng viên cho người NGOÀI tổ chức** | *"Cách chia sẻ ứng viên cho thành viên bên ngoài"* | Chỉ chia sẻ trong hội đồng (`rc_council`) |
| 11 | **Nhập/xuất Excel** | 5 bài nhập + 2 bài xuất | Không route import/excel nào trong `recruit` |
| 12 | **Luồng duyệt đề xuất CÀI ĐƯỢC** | *"Cài đặt luồng duyệt đề xuất tuyển dụng"* + *"...đề xuất nhận tuyển"* | `rc_requests.status` phẳng một cấp; `0703` chỉ thêm `approved_at`/`approved_by` cho `rc_campaigns` |
| 13 | **Mẫu tin tuyển dụng + tạo hàng loạt** | *"Hướng dẫn tạo Mẫu tin tuyển dụng"*, *"Tạo hàng loạt tin tuyển dụng từ file exel"* | Không có khái niệm "tin tuyển dụng" tách rời |
| 14 | Zalo OA, Base Loader, chuyển tiếp Outlook | 3 bài | Không có |

### CloneBase có, Base (theo 88 bài) KHÔNG có

| # | Chức năng | Bằng chứng |
|---|---|---|
| A | **Hội đồng tuyển dụng có vai trò theo luật** — chủ tịch / phó chủ tịch / thư ký / uỷ viên | `rc_council.role` ([0028:—](../../crates/platform-core/migrations/0028_recruit.sql)) |
| B | **Điểm ưu tiên theo đối tượng chính sách**, cộng vào điểm xếp hạng | `rc_candidates.priority_code`, `priority_points`, `total_score`, `rank_no` |
| C | **Xử lý ĐỒNG HẠNG** | `rc_candidates.result` nhận `tie` |
| D | **Phiếu chấm hội đồng đúng nghĩa** — mỗi uỷ viên một phiếu, có nháp/đã nộp, đếm được số phiếu | `rc_scores` (`UNIQUE (candidate_id, round_id, grader_id)`, `status: draft/submitted`) + `rc_round_results.sheets` |
| E | **Ba kiểu chấm cho từng vòng** | `rc_rounds.scoring`: `sheet` (phiếu hội đồng) / `direct` (nhập thẳng) / `pass_fail` |
| F | **Cơ sở pháp lý + số quyết định công nhận kết quả** trên đợt tuyển | `rc_campaigns.legal_basis`, `result_decision_no`, `notice_date` |
| G | **Hội đồng CHỈ THẤY trường cần để chấm** — che số điện thoại, email, địa chỉ, ghi chú | `MEMBER_CAND_FIELDS` + `candidate_for(full, manage)` ([campaign.rs:595](../../crates/platform-web/src/recruit/campaign.rs#L595)) — gác ở backend, không phải ẩn ở giao diện |
| H | **Đồng ý xử lý dữ liệu cá nhân** | `rc_candidates.consent`, `consent_at` |
| I | **Tự ẩn danh hồ sơ khi hết hạn lưu** | `retention_due()` + `anonymized_at`; thư bị chặn gửi cho hồ sơ đã ẩn danh ([recruit.rs:824](../../crates/platform-web/src/recruit.rs#L824)) |
| J | **Vòng đời đợt tuyển đúng thủ tục hành chính** | `rc_campaigns.status`: `draft → open → in_progress → finalized → announced → closed`, mỗi mốc có `*_at` + `*_by` |

---

## 4. Vì sao khác — và vì sao KHÔNG nên bê nguyên Base sang

Base E-Hiring tối ưu cho **phễu**: hút nhiều hồ sơ từ nhiều nguồn, sàng nhanh, giữ lại dùng sau
(talent pool), tự động hoá liên lạc. Cơ quan nhà nước **không chạy phễu**: mỗi đợt tuyển là một
**thủ tục hành chính có cơ sở pháp lý**, chỉ tiêu được duyệt trước, hội đồng chấm bằng phiếu, kết
quả xếp hạng có điểm ưu tiên và ra quyết định công nhận. Hồ sơ **không** được dùng lại sang đợt
khác — đó là lý do `campaign_id NOT NULL`, và cũng là lý do có `retention_months` + `anonymized_at`.

Nên trong 14 mục thiếu ở trên, phải tách làm hai:

- **Nên bổ sung** (hợp cả hai bài toán): đơn ứng tuyển công khai (1 cửa nộp hồ sơ trực tuyến),
  nhập/xuất Excel, gộp hồ sơ trùng, SLA từng vòng, luồng duyệt đề xuất nhiều cấp.
- **Chỉ cần nếu bán cho doanh nghiệp**: talent pool, jobsite, blacklist, chấm AI, Zalo OA,
  Base Loader, mẫu tin tuyển dụng.

Đây đúng là chỗ câu **"cái bàn đa năng"** của HCTH phải trả lời: giữ cột cứng cho phần luật đã
quy định (hội đồng, điểm ưu tiên, quyết định), mở đường tự thêm cho phần còn lại.

---

## 5. Tôi tưởng là thiếu, kiểm lại thì KHÔNG

Bốn lần trong một phiên. Lần nào cũng suýt viết "ta không có" rồi đọc mã mới thấy có.

### 5.1 Nối sang Onboard — tưởng thiếu, hoá ra có

Base có bài *"Liên kết Đề xuất nhận tuyển - Quy trình Onboard"*. Tôi định xếp vào mục thiếu vì
`recruit` và `onboarding` là hai phân hệ tách rời. Kiểm thì
[campaign.rs:1836](../../crates/platform-web/src/recruit/campaign.rs#L1836) gọi thẳng
`crate::onboarding::start_for_hire(...)` rồi ghi `rc_candidates.onboarding_id`. **Có, và nối ở
backend chứ không phải thao tác tay.**

### 5.2 Mẫu email — tưởng không có, hoá ra có cả biến thay thế

Base có 3 bài về mẫu email tự động. Tôi `grep` route `template` trong `recruit` → **không ra gì**,
suýt kết luận "CloneBase gửi thư cứng hoặc không gửi thư". Đọc
[recruit.rs:522](../../crates/platform-web/src/recruit.rs#L522) thì có `templates()`: đọc cấu hình
`recruit.templates`, **đè lên** `default_templates()`, lưu qua
[plan.rs:160](../../crates/platform-web/src/recruit/plan.rs#L160). Ba loại thư `invite`,
`result_pass`, `result_fail`, mỗi loại có `subject` + `body`, thay **9 biến**: `{{ho_ten}}`,
`{{dot_tuyen_dung}}`, `{{vi_tri}}`, `{{co_quan}}`, `{{dien_thoai}}`, `{{han_hoan_thien}}`,
`{{thoi_han_luu}}`, `{{ngay_thong_bao}}`, `{{tong_diem}}`. Đúng là **công cụ dựng** (quy tắc 4) —
sửa được, không phải chữ cứng.

**Bài học lặp lại lần thứ ba trong ngày: `grep` không ra ≠ không có.** Route không tên `template`
vì mẫu thư nằm trong cấu hình phân hệ, không phải tài nguyên riêng.

### 5.3 Dò hồ sơ trùng — tưởng thiếu cả dò lẫn gộp

Base có 3 bài về hồ sơ trùng. Tôi định ghi "CloneBase không có". Thực ra có
`find_duplicates(...)` / `duplicates_of(...)` ([recruit.rs:812](../../crates/platform-web/src/recruit.rs#L812))
dò theo **họ tên + ngày sinh + điện thoại + email**, và có sẵn
`idx_rc_cand_email`, `idx_rc_cand_phone`. **Dò thì có, gộp thì không.** Khác biệt thật thu hẹp từ
"không có gì" xuống "thiếu bước gộp".

### 5.4 Ẩn danh — không phải "tưởng thiếu", mà là Base mới thiếu

Tôi tìm trong 88 bài Base xem có vòng đời ẩn danh hồ sơ không. **Không bài nào.** Trong khi
CloneBase có `retention_months` (mặc định 12), `retention_due()` quét hồ sơ hết hạn, `anonymized_at`,
và chặn gửi thư cho hồ sơ đã ẩn danh. Đây là chiều **ngược lại** của phép đo — nhắc rằng đọc kỹ
một phía cũng để biết phía kia hở chỗ nào.

---

## 6. Việc tiếp (ghi nhận, chưa làm)

- [ ] **Đơn ứng tuyển công khai** — mục thiếu đáng giá nhất, hợp cả hai bài toán (dân nộp hồ sơ
      trực tuyến thay vì nộp giấy). Chạm PII nên phải xét kỹ phân quyền trước khi mở route công khai.
- [ ] **Gộp hồ sơ trùng** — đã dò được rồi, chỉ thiếu bước gộp.
- [ ] **Nhập/xuất Excel** cho hồ sơ ứng viên và lịch phỏng vấn.
- [ ] **SLA từng vòng** — thêm cột hạn vào `rc_rounds`.
- [ ] **Luồng duyệt đề xuất nhiều cấp** — `rc_requests.status` đang phẳng; cân nhắc nối thẳng vào
      phân hệ `workflow` thay vì dựng luồng riêng.
- [ ] Phân hệ `recruit` **không phát sự kiện tự động hoá nào** (đã đo ở
      [DOI-CHIEU-LIEN-APP.md](DOI-CHIEU-LIEN-APP.md)) — quyết xem có đưa vào `EVENTS` không.
      **Không sửa `automation.rs` ở phiên này.**
