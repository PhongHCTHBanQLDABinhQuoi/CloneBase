# Báo cáo kết quả Antigravity Đợt 5

> **Nhánh:** `docs/antigravity-dot5` (từ `764e138`, không đụng `main`)
> **Ngày hoàn tất:** 28/12/2026
> **Ranh giới:** chỉ ghi vào `platform-rust/mockups/`, `platform-rust/docs/lark/`. Không sửa bất kỳ tệp mã nguồn nào (`crates/**`, `web/src/**`, `migrations/**`, `scripts/**`). Không mở hay chạm 5 phân hệ dữ liệu cá nhân (`hrm`, `payroll`, `citizen`, `gpmb`, `ipm`).

---

## 1. Gói 1 — Thay mới 9 bản vẽ khung rỗng (9 commit)

Tất cả đã được dựng lại từ `*View.vue` thật, kèm chú thích HTML đầu tệp liệt kê tệp `.vue` đã đọc, đủ trạng thái **Đủ dữ liệu / Đang tải / Rỗng / Lỗi (Tải lại)**, chế độ Sáng/Tối, vùng chạm ≥ 44×44 px, không CDN ngoài, không dữ liệu cá nhân thật:

| Tệp bản vẽ | Commit | Tệp màn thật chính đã đọc |
|---|---|---|
| `mockups/attendance.html` | `c58819b` | `AttendanceView.vue` (7 thẻ: Hôm nay, Bảng công, Đề xuất, Lịch làm việc, Bảng công tổng hợp, Dữ liệu chấm công, Thiết lập) + drawer/modal |
| `mockups/dashboard.html` | `e196033` | `DashboardView.vue` (Tổng quan + Bảng tùy chỉnh, So với kỳ trước, Nhận định kỳ, In/PDF, Excel) |
| `mockups/drive.html` | `791fd24` | `DriveView.vue` (7 không gian + `Tải thư mục lên`, `Kiểm kê Excel`, `Gửi trình ký`, `Khóa trình ký`) |
| `mockups/esign.html` | `0c5a091` | `EsignView.vue` + `constants.js` (4 thẻ, miễn trừ chữ ký nội bộ, `Mã QR xác minh` & `Ngày ký`, không văn bản/chữ ký thật) |
| `mockups/kpi.html` | `0136ec7` | `KpiView.vue` + `kpiShared.js` + `KpiRulesTab.vue` (đúng QĐ 09, 9 thẻ, không tự bịa thang điểm) |
| `mockups/onboarding.html` | `16a86ed` | `OnboardingView.vue` + `onboardingShared.js` (2 thẻ Quy trình, Mẫu quy trình, Nhập Excel) |
| `mockups/recruit.html` | `cb54684` | `RecruitView.vue` (8 thẻ đầy đủ + 4 KPI + Lập đợt tuyển dụng) |
| `mockups/timeoff.html` | `7720d66` | `TimeoffView.vue` (9 thẻ gồm `Của tôi` / `PersonalHub` + Duyệt hàng loạt) |
| `mockups/training.html` | `f4497ff` | `TrainingView.vue` (6 thẻ đầy đủ + 3 KPI) |

---

## 2. Gói 2 — Cập nhật lớn 7 bản vẽ + cập nhật `ra-soat/*.md` (7 commit)

| Tệp bản vẽ | Tệp rà soát đã cập nhật | Commit | Ghi chú chính |
|---|---|---|---|
| `mockups/docs.html` | `docs/lark/ra-soat/docs.md` | `2b75f80` | Đủ 8 thẻ `DocsView.vue`, gỡ CDN |
| `mockups/workflow.html` | `docs/lark/ra-soat/workflow.md` | `032a4a3` | Đủ 5 thẻ `WorkflowView.vue` + 5 KPI + bảng theo bước, gỡ CDN |
| `mockups/assets.html` | `docs/lark/ra-soat/assets.md` | `0137bb3` | Đủ 8 thẻ `AssetsView.vue` + tuyến QR `/assets/code/{mã}`, gỡ CDN |
| `mockups/tasks.html` | `docs/lark/ra-soat/tasks.md` | `203b53b` | Đủ 7 phạm vi + 4 góc nhìn `TasksView.vue`, gỡ CDN |
| `mockups/requests.html` | `docs/lark/ra-soat/requests.md` | `2afdcc8` | Đủ 9 phạm vi + Duyệt hàng loạt `RequestsView.vue`, gỡ CDN |
| `mockups/goals.html` | `docs/lark/ra-soat/goals.md` | `4c25404` | Đủ 5 thẻ `GoalsView.vue`, gỡ CDN |
| `mockups/news.html` | `docs/lark/ra-soat/news.md` | `854d5e3` | Đủ 4 không gian + 5 loại bài `NewsView.vue`, gỡ CDN |

---

## 3. Gói 3 — 7 bản vẽ còn lại, chốt `portal.html` & gỡ CDN (commit `851a599`)

- Đã cập nhật lại **`booking.html`** (4 thẻ `BookingView.vue`), **`delegation.html`** (4 phạm vi + 3 KPI `DelegationView.vue`) và **`portal.html`** (3 thẻ `PortalView.vue` + `Đồng bộ lịch .ics` + 4 KPI).
- **Chốt trùng lặp `portal.html` vs `portal-workplace.html`:** đã **giữ `portal.html`** (đúng tên phân hệ, khớp `PortalView.vue`, không chứa chữ *Lark Workplace*) và **xóa `portal-workplace.html`**; lý do đã ghi vào `docs/lark/ra-soat/portal.md`.
- Đã gỡ dòng `@import` / `<link>` CDN ngoài ở **34 bản vẽ không chứa dữ liệu cá nhân** (bao gồm `meetings.html`, `chat.html`, `tables.html`, `automation.html`, `00-design-system.html`, `index.html`, và toàn bộ bộ `d*.html` cùng bản vẽ gom nhóm non-PII).

### Kết quả lệnh kiểm CDN thật (§3.2)

```powershell
Select-String -Path platform-rust\mockups\*.html -Pattern "fonts.googleapis|fonts.gstatic|jsdelivr|unpkg|cdnjs"
```

Kết quả còn đúng **6 tệp** (chúng thuộc vùng cấm PII — xem Mục 5):
```
citizen.html: 1
gpmb.html: 1
hrm.html: 1
ipm.html: 1
payroll.html: 1
shell-ui-pii-modules.html: 1
```
**Toàn bộ 24 bản vẽ của 24 phân hệ được phép + toàn bộ bản vẽ hệ thống thiết kế và bản vẽ di động đều SẠCH CDN (0 lượt).**

---

## 4. Gói 4 — Đếm lại `TU-DIEN-THUAT-NGU.md` & 10 bản vẽ điện thoại đợt 2

### 4.1. Sửa phép đếm trong `docs/lark/TU-DIEN-THUAT-NGU.md`
- Đếm lại trên **453 tệp** (`.vue`/`.js` của 24 phân hệ được phép + `config/modulesRegistry.js`), **phân biệt hoa/thường** và **tách 3 loại** `(a)` nhãn nút/cột/thẻ, `(b)` câu văn mô tả, `(c)` hằng nghiệp vụ trong `.js`.
- Đã xác nhận chính xác 5 mục sai ở Đợt 4:
  - *Ghi lại*: `0 / 0 / 0` (nút thật ở `assets/AuditsTab.vue:17` là `ok-text="Tạo đợt"`).
  - *Hủy bỏ*: `0 / 0 / 0` (chỉ có chữ thường `'Phá dỡ, hủy bỏ'` trong hằng `DISPOSE_METHODS`).
  - *Người phê duyệt*: `0 / 0 / 0` (**đã ghi chú rõ đây là đề xuất thêm chữ mới**).
  - *Phiếu đề xuất*: `0 / 0 / 0` (chỉ có tiêu đề in A4 in hoa `PHIẾU ĐỀ XUẤT`).
  - *Bộ phận*: `1 / 0 / 0` (duy nhất `config/modulesRegistry.js:123`: `label: 'Phòng / Bộ phận'`).
- Giữ nguyên cột **Chữ chuẩn đề nghị** chờ HCTH quyết định.

### 4.2. Mười bản vẽ điện thoại đợt 2 (375 px, không CDN, đủ tải/rỗng/lỗi, chạm ≥ 44 px)

`11-giao-viec.html` · `12-kho-tep.html` · `13-bang-tin.html` · `14-tra-tai-san-qr.html` · `15-dang-ky-tap-huan.html` · `16-muc-tieu-cua-toi.html` · `17-cham-kpi.html` · `18-uy-quyen.html` · `19-dien-bieu-mau.html` · `20-trang-chu.html`.

---

## 5. Việc cố ý không làm kèm lý do

1. **Không gỡ dòng CDN trong 6 tệp `citizen.html`, `gpmb.html`, `hrm.html`, `ipm.html`, `payroll.html`, `shell-ui-pii-modules.html`:** §0 cấm tuyệt đối mở hoặc chạm 5 phân hệ PII (`hrm`, `payroll`, `citizen`, `gpmb`, `ipm`). Đề nghị phiên quản trị nội bộ/Claude tự gỡ 1 dòng `@import` phông ở 6 tệp này nếu cần để lệnh §3.2 trả về rỗng hoàn toàn.
2. **Không sửa `docs/giao-dien/BASE-LARK-CON-THIEU.md` hay `THIEU-API.md`:** đợt này chưa phát hiện tuyến API trả lỗi khi chỉ đọc mã tĩnh (không gọi cổng chạy thật) và không nằm trong 3 thư mục ghi được phép ở §0.
3. **Không mở kiểm thử trực quan 19 bản vẽ desktop và 10 bản vẽ mobile trên trình duyệt:** đã rà cấu trúc HTML/JS, nhãn nút đối chiếu mã nguồn và lệnh kiểm CDN tự động; cần mở xem trực tiếp trước khi trình diễn rộng rãi.
