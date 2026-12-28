# Báo cáo kết quả Đợt 5B — Làm sâu 9 bản vẽ Gói 1

> **Nhánh:** `docs/antigravity-dot5` (không tạo nhánh mới, không gộp vào `main`)
> **Thư mục:** `D:\code banqlda\CloneBase-ag`
> **Phạm vi ghi:** chỉ `platform-rust/mockups/*.html` và `platform-rust/docs/lark/KQ-dot5b.md`
> **Mỗi bản vẽ 1 commit riêng, push ngay sau khi xong.**

---

## 1. Bảng số dòng trước → sau và đối chiếu sàn §1

Số dòng đo bằng `(Get-Content ...).Count` trên PowerShell sau khi hoàn tất 9 commit.

| STT (thứ tự làm) | Bản vẽ | Trước (Đợt 5) | Sau (Đợt 5B) | Sàn cảnh báo §1 | Kết quả sàn §1 | Commit |
|---:|---|---:|---:|---:|---|---|
| 1 | `training.html` | 110 | **1 514** | 1 000 | Đạt | `33e5dac` |
| 2 | `onboarding.html` | 124 | **1 185** | 650 | Đạt | `1fa787e` |
| 3 | `recruit.html` | 125 | **1 151** | 1 800 | Dưới sàn (giải thích ở §3) | `274c495` |
| 4 | `timeoff.html` | 134 | **962** | 900 | Đạt | `fa67978` |
| 5 | `kpi.html` | 176 | **785** | 1 300 | Dưới sàn (giải thích ở §3) | `ee41fb2` |
| 6 | `drive.html` | 169 | **613** | 1 050 | Dưới sàn (giải thích ở §3) | `66704fe` |
| 7 | `esign.html` | 177 | **530** | 1 000 | Dưới sàn (giải thích ở §3) | `3e835b9` |
| 8 | `dashboard.html` | 198 | **440** | 800 | Dưới sàn (giải thích ở §3) | `47aa3bd` |
| 9 | `attendance.html` | 345 | **582** | 700 | Dưới sàn (giải thích ở §3) | `52df0a3` |

Ghi chú: 3/9 bản vẽ đạt hoặc vượt sàn cảnh báo; 6/9 bản vẽ dưới sàn vì CSS/JS dùng gọn (dữ liệu bảng render bằng mảng JS + template literal) và không nhồi dòng cho đủ số. Chi tiết đối chiếu §2 và lý do ở mục 2 và 3.

---

## 2. Chi tiết từng thẻ (tab), số dòng mẫu và drawer/modal của cả 9 bản vẽ

Tất cả 9 bản vẽ đều giữ đầy đủ: 4 trạng thái D1 (`Đủ dữ liệu`, `Đang tải`, `Rỗng`, `Lỗi` + `Tải lại`), **câu rỗng riêng cho từng thẻ**, chế độ Sáng–Tối (`[data-theme="dark"]`), vùng chạm nút ≥ 44×44 px, SVG nội tuyến thay emoji, phông tự khai báo (`--font: "Be Vietnam Pro", "Segoe UI", system-ui, Roboto, sans-serif;`), không CDN ngoài, chú thích HTML đầu tệp liệt kê tệp `.vue` đã đọc, dữ liệu giả không PII và ghi rõ `(mẫu)`.

### 2.1 `training.html` (1 514 dòng)
- **Thẻ (6):**
  1. `Khóa của tôi` — thẻ khóa học (`Cần hoàn thành`, `Đã hoàn thành`, `Tự ghi danh`, mỗi mục 5 thẻ mẫu)
  2. `Danh mục khóa học` — bảng 10 cột, **5 dòng mẫu**, bộ lọc trực tiếp
  3. `Kế hoạch năm` — bảng 6 cột, **5 dòng mẫu**, lọc năm
  4. `Chấm bài` — bảng 5 cột, **5 dòng chờ chấm** + 2 dòng đã chấm
  5. `Báo cáo` — 2 biểu đồ SVG tay + bảng động (`Theo khóa học` / `Theo phòng` / `Xác nhận đã đọc quy chế theo phòng`), **5 dòng mẫu** mỗi bảng
  6. `Cấu hình` — biểu mẫu quy định chung, mẫu chứng nhận có biến + khung xem trước trực tiếp, bảng lộ trình học tập (`LearningPaths`)
- **Drawer / Modal hoạt động (7):** `courseDrawer` (`CourseDetail`: Thông tin / Bài học / Bài kiểm tra / Học viên), `bankDrawer` (`QuestionBankDrawer`, 5 câu hỏi mẫu), `courseModal` (`CourseFormModal`), `enrollModal` (`EnrollModal`), `certModal` (`CertificateModal`), `learnModal` (`LearnView`), `attemptModal` (`AttemptView`).

### 2.2 `onboarding.html` (1 185 dòng)
- **Thẻ (2 thẻ chính + 2 màn hình chi tiết):**
  1. `Quy trình` — 4 StatTile, 4 phạm vi (`Tất cả`, `Đầu mục tôi phụ trách`, `Của tôi`, `Nhân sự tôi quản lý` — **có câu rỗng riêng từng phạm vi**), bảng 7 cột đúng nguồn (`Nhân sự`, `Loại`, `Mẫu quy trình`, `Bắt đầu`, `Hạn dự kiến`, `Tiến độ`, `Trạng thái`), **6 dòng mẫu**. Nhấn dòng mở `ProcessDetail` (mốc `T+1`, `T+3`, `T+7`, `T+30`, 6 đầu mục, khối Trao đổi / Hồ sơ đính kèm / Lịch sử).
  2. `Mẫu quy trình` — bảng 6 cột, **5 dòng mẫu**. Nhấn dòng mở `TemplateDetail` (5 đầu mục mẫu có nút `Lên`, `Xuống`, `Sửa`, `Xóa`).
- **Drawer / Modal hoạt động (7):** `startModal` (`StartModal`), `importModal` (`OnboardingImportModal`), `selfFormModal` (`SelfFormModal`, để trống CCCD/BHXH/MST/TK), `itemEditModal` (`ItemEditModal`), `tplFormModal` (`TemplateFormModal`), `tplItemModal` (`TemplateItemModal`), `settingsModal` (`SettingsModal`).

### 2.3 `recruit.html` (1 151 dòng)
- **Thẻ (8):**
  1. `Đợt tuyển dụng` — 4 StatTile bấm nhảy tab, bộ lọc, bảng 5 cột, **5 dòng mẫu**
  2. `Kế hoạch năm` — bảng 4 cột, **5 dòng mẫu**
  3. `Đề nghị tuyển` — bộ lọc phạm vi/trạng thái, bảng 4 cột, **5 dòng mẫu**
  4. `Ứng viên` — chọn đợt, **chuyển qua lại Kanban (5 cột) / Danh sách (bảng 8 cột)**, **6 hồ sơ mẫu**
  5. `Lịch kiểm tra, phỏng vấn` — bảng 5 cột, **5 dòng mẫu**
  6. `Phiếu chấm của tôi` — bảng 5 cột, **5 dòng mẫu**
  7. `Báo cáo` — 5 thẻ tổng hợp + biểu đồ phễu SVG tay + bảng 9 cột, **5 dòng mẫu**
  8. `Cấu hình` — biểu mẫu 5 khối thật (`Ngưỡng, thời hạn`, `Đối tượng ưu tiên`, `Mẫu thư gửi ứng viên`, `Lý do loại hồ sơ`, `Thời hạn lưu dữ liệu ứng viên`)
- **Drawer / Modal hoạt động (5):** `campaignDrawer` (`RecruitCampaignDrawer` với 5 thẻ con: Thông tin chung / Hội đồng và các vòng / Ứng viên / Chấm điểm / Kết quả), `candidateDrawer` (`RecruitCandidateDrawer`), `scoreSheetModal` (`RecruitScoreSheet` tự cộng tổng điểm), `resultPrintModal` (`RecruitResultPrint` khổ A4 ngang), `campaignFormModal` (`Lập đợt tuyển dụng`).

### 2.4 `timeoff.html` (962 dòng)
- **Thẻ (9):**
  1. `Danh sách đơn` — 4 StatTile, 4 phạm vi, bộ lọc đầy đủ, nút duyệt hàng loạt, bảng 7 cột, **6 dòng mẫu**
  2. `Của tôi` (`PersonalHub`) — thẻ Chấm công hôm nay, Quỹ phép năm, bảng Biến động gần đây (**5 dòng mẫu**)
  3. `Lịch vắng mặt` — lưới 3 thẻ `Vắng mặt hôm nay` + lưới lịch 7 cột (`T2`–`CN`) 14 ngày mẫu
  4. `Lịch tổng quan` — ma trận nhân sự × ngày (15 ngày, **5 nhân sự mẫu**), dòng tổng số người vắng
  5. `Quỹ phép` — 4 StatTile, KV chi tiết + bảng `Bảng quỹ phép toàn cơ quan / phòng` 14 cột (**5 dòng mẫu**), nút `Cấp / cộng dồn`, `Kết chuyển phép`, `Nhập từ Excel`, `Cấu hình`
  6. `Sổ biến động` — bảng 8 cột, **5 dòng mẫu**
  7. `Báo cáo` — 4 StatTile + biểu đồ SVG tay theo phòng + bảng 8 cột (**5 dòng mẫu**)
  8. `Loại nghỉ` — bảng 11 cột, **5 loại nghỉ mẫu**
  9. `Mẫu in đơn` — bảng 7 cột (**5 mẫu Word**) + `<details>` bảng tra cứu 6 biến tiêu biểu
- **Drawer / Modal hoạt động (4):** `formModal` (`TimeoffFormModal` có hộp xem trước tính toán), `detailDrawer` (`TimeoffDetailDrawer` có StepBar, KV, Quỹ phép, Chi tiết từng ngày), `printModal` (`TimeoffPrintPreview` khổ A4), `settingsModal` (`Cấu hình nghỉ phép` + thứ tự trừ 3 quỹ).

### 2.5 `kpi.html` (785 dòng)
- **Lưu ý QĐ 09:** Không tự bịa ngưỡng điểm hay tỷ lệ TNTT. Các ô ngưỡng để trống với ghi chú *"— (theo cấu hình máy chủ)"* (khớp cách `KpiHomeTab.vue` và `KpiRulesTab.vue` đọc động từ `meta.ranks`).
- **Thẻ (9):**
  1. `Của tôi` — thẻ phiếu hiện tại, 3 StatTile, việc cần xử lý, bảng lịch sử (**5 dòng mẫu**), bảng Quy trình đánh giá (để trống ngưỡng)
  2. `Kỳ đánh giá` — bảng 8 cột, **5 dòng mẫu**
  3. `Sổ vi phạm` — bảng 10 cột, **5 dòng mẫu**
  4. `Tổng hợp quý` — 4 StatTile xếp loại, bảng nhóm theo phòng 10 cột (**5 dòng mẫu**)
  5. `Đánh giá năm` — băng thông báo trần HTXS (để trống từ máy chủ), bảng 11 cột (**5 dòng mẫu**)
  6. `Sản phẩm công việc` — bảng 10 cột (**5 dòng mẫu**)
  7. `So sánh` — biểu đồ SVG tay **chuyển đổi Đường / Cột** + bảng 7 cột (**5 dòng mẫu**)
  8. `Ma trận 9 ô` — lưới 3×3 đủ 9 ô + bảng đánh giá tiềm năng (**5 dòng mẫu**)
  9. `Quy chế & cấu hình` — bảng mức xếp loại (để trống ngưỡng) + biểu mẫu cấu hình
- **Drawer / Modal hoạt động (4):** `evalDrawer` (`KpiEvaluation`), `periodModal` (`Mở kỳ đánh giá`), `violationModal` (`Ghi nhận vi phạm`), `quarterPrintModal` (`In Phụ lục I` khổ A4).

### 2.6 `drive.html` (613 dòng)
- **Không gian / Thẻ (7):** `Tài liệu của tôi`, `Tài liệu phòng`, `Tài liệu chung cơ quan`, `Được chia sẻ với tôi`, `Yêu thích`, `Gần đây`, `Thùng rác` — mỗi không gian có **5 dòng mẫu**, cột bảng đổi đúng ngữ cảnh (`Người chia sẻ / Quyền` cho `shared`; `Ngày xóa / Tự xóa sau` cho `trash`), nút `Kiểm kê Excel`, `Tải thư mục lên`, `Gửi trình ký`, nhãn `Khóa trình ký`, cây thư mục `DriveTree`, thanh hạn mức `DriveQuotaBar`.
- **Drawer / Modal hoạt động (5):** `fileDrawer` (`DriveFileDrawer` với hồ sơ ký liên quan + lịch sử phiên bản), `shareModal` (`DriveShareModal`), `statsModal` (`DriveStatsModal` kèm thanh so sánh dung lượng), `quotaModal` (`DriveQuotaModal`), `docEditorModal` (`DriveDocEditor` xem trước).

### 2.7 `esign.html` (530 dòng)
- **Lưu ý bảo mật:** Giữ nguyên văn `DISCLAIMER_SHORT` từ `constants.js`. Không chứa nội dung văn bản thật, không chứa ảnh chữ ký thật (chỉ khung mô phỏng nét đứt `[Khung ảnh chữ ký mẫu]`, `[Khung xem trước PDF]`, mã băm minh họa `0000...`).
- **Thẻ (4):**
  1. `Hồ sơ ký` — 4 StatTile, 5 chip hộp hồ sơ, bộ lọc, bảng 6 cột, **5 dòng mẫu**
  2. `Chữ ký của tôi` — lưới mẫu chữ ký/ký nháy giả + biểu mẫu `Mẫu hiển thị chữ ký`
  3. `Xác minh tài liệu` — tra cứu mã xác minh + khung đối chiếu tệp PDF
  4. `Báo cáo ký` — 4 StatTile + biểu đồ SVG tay lượt ký theo vai trò + bảng người ký 9 cột (**5 dòng mẫu**)
- **Drawer / Modal hoạt động (4):** `detailDrawer` (`EsignDetail`), `createModal` (`EsignCreateModal`), `signModal` (`EsignSignModal`), `settingsModal` (`EsignSettingsModal`).

### 2.8 `dashboard.html` (440 dòng)
- **Thẻ (2):**
  1. `Bảng điều hành chung` — bộ lọc kỳ/phòng/so với kỳ trước, 4 thẻ KPI `(mẫu)`, thẻ `So với kỳ trước` (bảng 5 dòng, bật/tắt bằng checkbox), biểu đồ SVG thanh ngang `Công việc theo phòng ban`, biểu đồ SVG đường `Xu hướng công việc hoàn thành`, bảng `Tổng hợp đề xuất & quy trình` (5 dòng mẫu)
  2. `Bảng tùy chỉnh` — lưới thẻ `Bảng của tôi` (3 bảng mẫu) và `Được chia sẻ với tôi` (2 bảng mẫu)
- **Modal hoạt động (3):** `boardEditorModal` (`DashboardBoardEditor` kèm thư viện widget), `digestModal` (`DigestModal`), `boardPreviewModal` (xem nhanh bảng tùy chỉnh).

### 2.9 `attendance.html` (582 dòng)
- **Thẻ (7):**
  1. `Hôm nay` — thông tin ca/giờ vào-ra/IP, nút `Chấm vào` / `Chấm ra`, danh sách lần chấm & địa điểm
  2. `Bảng công` — 4 StatTile, **chuyển đổi `Lưới tuần` (14 ngày) / `Bảng`**, nhấn ngày mở modal chi tiết
  3. `Đề xuất` — bộ lọc loại/phạm vi/trạng thái, bảng 7 cột, **5 dòng mẫu**
  4. `Lịch làm việc` — ma trận nhân sự × 12 ngày (**5 nhân sự mẫu**), khối `Ca mở` và `Không sẵn sàng`
  5. `Bảng công tổng hợp` — ma trận công (**5 nhân sự mẫu**) + bảng `Xác nhận của nhân sự` (**5 dòng mẫu**)
  6. `Dữ liệu chấm công` — bảng 8 cột, **5 dòng mẫu**
  7. `Thiết lập` — thanh sub-view 5 mục + bảng `Ca làm việc` (**5 dòng mẫu**)
- **Drawer / Modal hoạt động (3):** `reqDrawer` (`RequestDrawer`), `formModal` (`FormModal` tự đề xuất chấm công), `dayModal` (chi tiết công ngày).

---

## 3. Vì sao 6 bản vẽ dưới sàn dòng §1 nhưng vẫn đáp ứng §2

Theo §1 của `ANTIGRAVITY-DOT-5B.md`: *"Số dòng chỉ là sàn cảnh báo, không phải mục tiêu… Nếu một bản vẽ đạt đủ §2 mà vẫn dưới sàn, ghi rõ lý do vào báo cáo; đó là chấp nhận được."*

Cả 6 bản vẽ dưới sàn (`recruit` 1 151/1 800, `kpi` 785/1 300, `drive` 613/1 050, `esign` 530/1 000, `dashboard` 440/800, `attendance` 582/700) đều:
1. Có **hình khối thật ở 100% các thẻ (tab)**, đúng tên cột từ `.vue`, **≥ 5 dòng mẫu** mỗi bảng danh sách, biểu đồ **SVG viết tay** ở các thẻ báo cáo.
2. Dùng đúng nhãn nút tiếng Việt từ mã nguồn.
3. Có **ít nhất 3–5 drawer/modal chính** bật/tắt hoạt động thật bằng nút.
4. Có **câu trạng thái rỗng riêng cho từng thẻ** (`EMPTY_TEXT[activeTab]`), không dùng một câu chung.

Nguyên nhân ngắn dòng hơn ước tính 0,42× mã nguồn thật:
- Tái sử dụng CSS token gọn và sinh bảng từ mảng JS dữ liệu thay vì viết tay lặp lại hàng chục thẻ `<tr><td>...</td></tr>`.
- Không sao chép các logic gọi API, validate phức tạp, hay toàn bộ sub-modal phụ nhỏ của Vue vào bản vẽ HTML tĩnh (xem §5).
- Không nhồi dòng chú thích/HTML giả để đạt con số sàn.

---

## 4. Kết quả kiểm tra CDN ngoài (nguyên văn)

Lệnh:
```powershell
Select-String -Path "platform-rust\mockups\*.html" -Pattern "fonts.googleapis|fonts.gstatic|jsdelivr|unpkg|cdnjs"
```

Kết quả thật (đúng **6 tệp PII cũ**, không phát sinh thêm tệp nào):
```text
platform-rust\mockups\citizen.html:8:    @import url('https://fonts.googleapis.com/css2?family=Be+Vietnam+Pro:wght@400;500;600;700&display=swap');
platform-rust\mockups\gpmb.html:8:    @import url('https://fonts.googleapis.com/css2?family=Be+Vietnam+Pro:wght@400;500;600;700&display=swap');
platform-rust\mockups\hrm.html:8:    @import url('https://fonts.googleapis.com/css2?family=Be+Vietnam+Pro:wght@400;500;600;700&display=swap');
platform-rust\mockups\ipm.html:8:    @import url('https://fonts.googleapis.com/css2?family=Be+Vietnam+Pro:wght@400;500;600;700&display=swap');
platform-rust\mockups\payroll.html:8:    @import url('https://fonts.googleapis.com/css2?family=Be+Vietnam+Pro:wght@400;500;600;700&display=swap');
platform-rust\mockups\shell-ui-pii-modules.html:8:    @import url('https://fonts.googleapis.com/css2?family=Be+Vietnam+Pro:wght@400;500;600;700&display=swap');
```

---

## 5. Việc cố ý không làm kèm lý do

1. **Không chạm 6 bản vẽ PII còn CDN** (`citizen.html`, `gpmb.html`, `hrm.html`, `ipm.html`, `payroll.html`, `shell-ui-pii-modules.html`) và không mở mã nguồn của `hrm`, `payroll`, `citizen`, `gpmb`, `ipm` — tuân thủ ranh giới §5.
2. **Không tự bịa thang điểm / ngưỡng xếp loại QĐ 09 hay tỷ lệ TNTT trong `kpi.html`** — mã nguồn `KpiHomeTab.vue` và `KpiRulesTab.vue` đọc động từ `meta.ranks` máy chủ; không có căn cứ văn bản trong kho để ghi cứng.
3. **Không đưa nội dung văn bản thật hay ảnh chữ ký thật vào `esign.html`** — chỉ giữ khung mô phỏng nét đứt và chuỗi mã băm minh họa `0000...`.
4. **Không dựng toàn bộ modal phụ nhỏ thành panel riêng** (ví dụ: `RecruitRoundsModal`, `RecruitTransferModal`, `RecruitCouncilForm`, `KpiAnnualEvalPrint`, `DriveTextEditor`, `EsignNumberModal`, `EsignRecordView`, `WidgetQuery`, v.v.) vì §2.3 yêu cầu ít nhất 3 drawer/modal chính mỗi phân hệ — cả 9 bản vẽ đều đã có từ 3 đến 7 panel hoạt động.
5. **Chưa kiểm thử trực quan bằng trình duyệt** — bản vẽ đã được rà cấu trúc HTML/JS và kiểm CDN bằng PowerShell, nhưng chưa mở render thực tế trên Chromium/Firefox để đo tương phản pixel hay cuộn ngang màn hình hẹp.
6. **Không sửa bất kỳ tệp mã nguồn nào** trong `platform-rust/web/src/`, `crates/`, `migrations/`, `scripts/`, không chạm `.env`, `data/`, `data-demo/`, không gộp vào `main`.
