# ANTIGRAVITY — ĐỢT 5B: làm sâu 9 bản vẽ của Gói 1

> **Nhánh làm việc:** `docs/antigravity-dot5` (làm tiếp trên nhánh cũ, **không** tạo nhánh mới, **không** chạm `main`).
> **Thư mục:** `D:\code banqlda\CloneBase-ag`
> **Tiền đề:** đọc `ANTIGRAVITY-DOT-5.md` (§0 ranh giới, §1 luật dựng bản vẽ) trước. Đợt 5B **không thay** các luật đó, chỉ nâng chuẩn nghiệm thu của Gói 1.

---

## 0. Vì sao có đợt này

Gói 1 đợt 5 đã dựng **đúng khung**: cả 9 bản vẽ đều có đủ 4 trạng thái (Đủ dữ liệu / Đang tải / Rỗng / Lỗi + nút Tải lại), có chế độ Sáng–Tối, có chú thích HTML đầu tệp liệt kê tệp `.vue` đã đọc, không CDN ngoài. Phần đó giữ nguyên, không phải làm lại.

**Nhưng ruột còn rỗng.** Đo thực tế trên nhánh:

| Bản vẽ | Số dòng sau đợt 5 | Nhận xét |
|---|---:|---|
| `attendance.html` | 345 | khá nhất, vẫn thiếu chiều sâu |
| `dashboard.html` | 198 | thẻ phụ chỉ có mô tả |
| `esign.html` | 177 | thẻ phụ chỉ có mô tả |
| `kpi.html` | 176 | thẻ phụ chỉ có mô tả |
| `drive.html` | 169 | thẻ phụ chỉ có mô tả |
| `timeoff.html` | 134 | gần như vẫn là khung |
| `recruit.html` | 125 | gần như vẫn là khung |
| `onboarding.html` | 124 | gần như vẫn là khung |
| `training.html` | **110** | **ngắn hơn cả bản khung cũ (119 dòng)** |

Dấu hiệu chung: thẻ (tab) đầu tiên có nội dung thật, **các thẻ còn lại chỉ là một dòng tiêu đề cộng một câu mô tả**, ví dụ trong `training.html`:

```html
<section data-panel="plans" class="card hidden"><h2>Kế hoạch năm</h2>
  <div class="faint">Lập kế hoạch đào tạo, bồi dưỡng năm và trình lãnh đạo phê duyệt.</div></section>
```

Đó là **mô tả bằng lời**, không phải bản vẽ. Người xem không thấy được màn hình sẽ trông ra sao. Đợt 5B là đi lấp đúng chỗ này.

---

## 1. Chuẩn đo — con số cứng, không phải "làm sâu hơn"

`admin.html` (1 447 dòng) được dựng từ **3 482 dòng mã thật** của `views/admin/` + `AdminView.vue` → tỷ lệ **bản vẽ / mã thật ≈ 0,42**. Áp đúng tỷ lệ đó cho 9 phân hệ này:

| Phân hệ | Mã thật (dòng) | **Sàn tối thiểu** | Hiện có | Còn thiếu |
|---|---:|---:|---:|---:|
| `recruit` | 5 003 | **1 800** | 125 | 1 675 |
| `kpi` | 3 305 | **1 300** | 176 | 1 124 |
| `drive` | 2 672 | **1 050** | 169 | 881 |
| `training` | 2 574 | **1 000** | 110 | 890 |
| `esign` | 2 567 | **1 000** | 177 | 823 |
| `timeoff` | 2 332 | **900** | 134 | 766 |
| `dashboard` | 2 038 | **800** | 198 | 602 |
| `attendance` | 1 845 | **700** | 345 | 355 |
| `onboarding` | 1 731 | **650** | 124 | 526 |

**Số dòng chỉ là sàn cảnh báo, không phải mục tiêu.** Dưới sàn thì gần như chắc chắn còn thẻ rỗng. Nhưng **nhồi dòng cho đủ số là vi phạm** — nghiệm thu thật nằm ở §2. Nếu một bản vẽ đạt đủ §2 mà vẫn dưới sàn, ghi rõ lý do vào báo cáo; đó là chấp nhận được.

---

## 2. Nghiệm thu thật — mỗi thẻ phải có gì

Áp cho **từng thẻ (tab) / từng phạm vi** của cả 9 bản vẽ. Thẻ nào không đủ 4 điều dưới đây thì coi như chưa làm:

1. **Có hình khối thật, không phải câu mô tả.** Thẻ dạng danh sách → một **bảng thật** với **đúng tên cột lấy từ mã nguồn** (đọc `<th>` / `columns` trong tệp `.vue` tương ứng) và **ít nhất 5 dòng mẫu**. Thẻ dạng biểu mẫu → các trường thật với đúng nhãn. Thẻ dạng báo cáo → các thẻ số liệu và khung biểu đồ (vẽ bằng CSS/SVG tay, **không** nạp thư viện biểu đồ).
2. **Nút đúng nhãn thật.** Mọi nút hành động phải lấy nguyên văn nhãn trong mã (`ok-text`, `label`, nội dung `<button>`). Không tự đặt tên nút.
3. **Drawer / modal chính hiện được.** Mỗi phân hệ có vài ngăn kéo hoặc hộp thoại là màn hình chính của nghiệp vụ (xem danh sách §3). Ít nhất **ba cái nặng nhất mỗi phân hệ** phải dựng thành panel xem được, bật bằng nút — không chỉ nhắc tên.
4. **Trạng thái rỗng riêng cho từng thẻ.** Hiện mỗi bản vẽ dùng chung một khối `#d1-empty`. Mỗi thẻ cần câu rỗng riêng đúng nghiệp vụ ("Chưa có đợt tuyển dụng nào", "Chưa có quỹ phép năm nay"…), vì đó mới là thứ người dùng thật gặp.

Giữ nguyên từ đợt 5, không được bỏ: 4 trạng thái tải/rỗng/lỗi, Sáng–Tối, vùng chạm ≥ 44×44 px, tương phản 4,5:1, không dùng riêng màu để truyền nghĩa, không biểu tượng emoji, **không CDN ngoài** (phông đặt `--font: "Be Vietnam Pro", "Segoe UI", system-ui, Roboto, sans-serif;`), chú thích HTML đầu tệp liệt kê tệp `.vue` đã đọc, thuật ngữ theo `docs/lark/TU-DIEN-THUAT-NGU.md`.

---

## 3. Kho thành phần thật của từng phân hệ

Đây là danh mục tệp phải đọc. Tệp càng nhiều dòng càng là màn hình chính — ưu tiên dựng những tệp in **đậm**.

- **recruit** (25 tệp): **RecruitCampaignDrawer** 592 · **RecruitCandidateDrawer** 501 · **RecruitCandidatesTab** 357 · RecruitView 329 · RecruitPlansTab 323 · RecruitSchedulesTab 233 · RecruitRequestsTab 211 · RecruitCandidateForm 200 · RecruitReportsTab 188 · RecruitCampaignForm 182 · RecruitResultPrint 173 · RecruitRoundsModal 169 · RecruitSettingsTab 157 · RecruitScoreSheet 155 · RecruitScheduleForm 151 · RecruitScoringTab 134 · RecruitTransferModal 125 · RecruitCouncilForm 119 · RecruitSheetsModal 112 · RecruitPositionForm 95 · RecruitImportModal 90 · RecruitCampaignPicker 40 · RecruitConfirm 39
- **kpi** (26 tệp): **KpiEvaluation** 454 · **KpiEvalPrint** 226 · KpiPeriodDetail 157 · KpiProductSheet 154 · KpiQuarterTab 156 · KpiViolationsTab 138 · KpiEvidence 134 · KpiCatalog 126 · KpiRulesTab 125 · KpiQuarterPrint 120 · KpiCompareTab 119 · KpiAnnualDetail 117 · KpiProductSheetPrint 117 · KpiViolationForm 112 · KpiAnnualEvalPrint 103 · KpiMatrixTab 97 · KpiAnnualTab 95 · KpiPeriodsTab 92 · KpiHomeTab 90 · KpiProductsTab 84 · KpiAnnualListPrint 82 · KpiPeer 72 · KpiSyncModal 68 · KpiConfirm 30
- **drive** (14 tệp): **DriveView** 825 · **DriveDocEditor** 532 · **DriveFileDrawer** 221 · DriveTextEditor 198 · DriveShareModal 165 · DriveQuotaModal 154 · DriveTree 102 · DriveStatsModal 86 · DriveMoveModal 84 · useSoftLock 70 · DriveVersionModal 58 · DriveNameModal 57 · DriveQuotaBar 29
- **training** (24 tệp): **LearnView** 298 · **AttemptView** 274 · CourseDetail 187 · QuestionBankDrawer 143 · CourseLearners 140 · trainingShared 125 · PlanDetail 122 · ReportsTab 111 · CertificateModal 108 · SettingsTab 103 · MyTab 96 · CoursesTab 81 · LessonFormModal 70 · EnrollModal 65 · LearningPaths 63 · PlanItemModal 62 · CourseReviews 56 · QuizFormModal 55 · GradingTab 44 · PlansTab 43 · MyCertificates 38
- **esign** (15 tệp): **EsignCreateModal** 468 · **EsignDetail** 372 · EsignListTab 217 · EsignSignatureModal 197 · EsignSignaturesTab 189 · EsignView 141 · EsignNumberModal 137 · PdfViewer 130 · EsignSignModal 129 · EsignReportTab 114 · EsignRecordView 112 · EsignVerifyTab 106 · EsignBatchModal 100 · EsignSettingsModal 78
- **timeoff** (13 tệp): **TimeoffFormModal** 341 · TimeoffView 323 · TimeoffBalancesTab 239 · TimeoffDetailDrawer 205 · TimeoffPrintPreview 168 · TimeoffCalendarTab 167 · TimeoffTypesTab 149 · TimeoffTemplatesTab 124 · TimeoffLedgerTab 123 · PersonalHub 112 · TimeoffOverviewTab 102 · TimeoffCompCard 100 · TimeoffReportTab 93
- **dashboard** (14 tệp): **DashboardWidgets** 355 · DashboardBoardView 257 · DashboardView 275 · DashboardCharts 221 · DashboardBoardEditor 166 · WidgetProjects 121 · WidgetKpiRank 120 · WidgetQuery 101 · WidgetTasks 96 · DashboardBoardsView 96 · DigestModal 95 · CompareCard 54 · boardUtils 33 · DashboardTabs 28
- **attendance** (12 tệp): **ScheduleTab** 322 · TimesheetTab 235 · MyTab 251 · ConfigTab 225 · RequestsTab 182 · PunchesTab 140 · RequestDrawer 132 · TodayTab 88 · FormModal 83 · AttendanceView 80
- **onboarding** (13 tệp): **ProcessDetail** 370 · StartModal 189 · ProcessList 174 · TemplateDetail 157 · TemplateList 157 · TemplateItemModal 131 · SelfFormModal 107 · ItemEditModal 86 · OnboardingImportModal 73 · SettingsModal 71 · TemplateFormModal 60 · PersonChip 28

Đường dẫn: `platform-rust/web/src/views/<phân hệ>/` và `platform-rust/web/src/views/<Phân hệ>View.vue`.

---

## 4. Thứ tự làm — xấu nhất trước

Làm đúng thứ tự này, **mỗi bản vẽ một commit**, để nếu dừng giữa chừng thì phần hỏng nặng nhất đã được xử lý:

`training` → `onboarding` → `recruit` → `timeoff` → `kpi` → `drive` → `esign` → `dashboard` → `attendance`

---

## 5. Cấm tuyệt đối (giữ nguyên từ đợt 5)

- **Không** mở hay chạm 5 phân hệ dữ liệu cá nhân: `hrm`, `payroll`, `citizen`, `gpmb`, `ipm`. Cả 6 tệp bản vẽ còn CDN thuộc nhóm này — **để nguyên**, đã có người khác nhận.
- **Không** ghi ngoài `platform-rust/mockups/`, `platform-rust/docs/lark/`, `platform-rust/docs/so-tay/`. Không chạm `crates/**`, `web/src/**` (chỉ **đọc**), `migrations/**`, `scripts/**`, `.env`, `data/`, `data-demo/`.
- **Không dữ liệu thật**: không tên người thật, chỉ `Nguyễn Văn A`, `0900000xxx`, `@example.test`; không số CCCD; không nội dung văn bản hay hình chữ ký thật trong `esign.html`.
- **Không bịa thang điểm KPI.** `kpi.html` phải bám Quyết định 09; thiếu căn cứ thì để trống và ghi vào báo cáo, không tự nghĩ ra mức điểm.
- **Không bịa số liệu nghiệp vụ.** Số trong thẻ KPI là số mẫu, phải ghi rõ "(mẫu)" như đợt 5 đã làm.
- **Không** sao chép giao diện hay thương hiệu Base / Lark.

---

## 6. Báo cáo

Ghi `platform-rust/docs/lark/KQ-dot5b.md`, gồm:

1. Bảng **số dòng trước → sau** của cả 9 bản vẽ, kèm cột đạt/không đạt sàn §1.
2. Với mỗi bản vẽ: **liệt kê tên từng thẻ** và bên cạnh ghi đã dựng dạng gì (bảng / biểu mẫu / báo cáo), **số dòng mẫu** trong bảng, **tên các drawer/modal** đã dựng thành panel.
3. Bản vẽ nào dưới sàn mà vẫn tự thấy đủ §2 → nói rõ lý do.
4. Kết quả thật của lệnh kiểm CDN (phải vẫn đúng 6 tệp PII, không thêm):

```powershell
Select-String -Path platform-rust\mockups\*.html -Pattern "fonts.googleapis|fonts.gstatic|jsdelivr|unpkg|cdnjs"
```

5. Mục **"Việc cố ý không làm kèm lý do"** như đợt 5 — phần này đợt trước làm tốt, giữ nguyên nếp đó.

Xong thì commit và `git push origin docs/antigravity-dot5`. **Không tự gộp vào `main`.**
