# Rà soát bản vẽ cũ: Đánh giá KPI (QĐ 09) (`kpi`)

> **Bản vẽ:** `platform-rust/mockups/kpi.html` (**120 dòng**, cập nhật lần cuối **2026-12-09**)
> **Giao diện thật:** `platform-rust/web/src/views/kpi/` (**25 tệp** .vue/.js)
> **Sổ tay đối chiếu:** `platform-rust/docs/so-tay/kpi.md`
> **Đánh giá nhanh:** **Lạc hậu nặng** — Đề nghị: **Thay mới hoặc bỏ (chỉ là khung 120 dòng)**

---

## 1. Thông tin kỹ thuật bản vẽ

| Tiêu chí | Bản vẽ `kpi.html` | Nhận xét |
|---|---|---|
| Tiêu đề HTML | Chấm điểm xếp loại KPI (QĐ 09) — Mockup bql-platform | — |
| Kích thước | 120 dòng | Khung tóm tắt sơ khai, thiếu nhiều màn con |
| Chế độ Sáng/Tối | Có (`data-theme="dark"`) | — |
| Trạng thái D1 (tải/rỗng/lỗi) | Có mô phỏng cơ bản | — |
| Phụ thuộc ngoài (CDN) | Có nạp Google Fonts ngoài (nên gỡ để mở ngoại tuyến) | — |
| Tệp nguồn màn thật | KpiAnnualDetail.vue, KpiAnnualEvalPrint.vue, KpiAnnualListPrint.vue, KpiAnnualTab.vue, KpiCatalog.vue, KpiCompareTab.vue, KpiConfirm.vue, KpiEvalPrint.vue, KpiEvaluation.vue, KpiHomeTab.vue, KpiMatrixTab.vue, KpiPeer.vue, KpiPeriodDetail.vue, KpiPeriodsTab.vue, kpiPrintConstants.js, ... (+10 tệp) | Tổng cộng **25 tệp** |

---

## 2. Bản vẽ đang thể hiện gì

Các thẻ và tiêu đề trích trực tiếp từ `mockups/kpi.html`:
- Tiêu đề: Chấm điểm xếp loại KPI (QĐ 09)
- Tiêu đề: Phiếu chấm Mẫu 1A · Tháng 12/2026

---

## 3. Khác biệt chính

### 3.1. Bản vẽ có nhưng màn thật không còn dùng đúng chữ đó
*(Cần kiểm tra xem là nhãn giả lập/tóm tắt cũ hay tính năng đã đổi tên)*
- `+ Tạo mới`
- `Chấm điểm xếp loại KPI (QĐ 09)`
- `Chưa mở kỳ đánh giá KPI tháng này`
- `D1 · kpi`
- `Design System`
- `Duyệt nhanh`
- `Phê duyệt / Xác nhận`
- `Phiếu chấm Mẫu 1A · Tháng 12/2026`
- `Tiêu đề / Nội dung chính *`
- `Workplace`

### 3.2. Màn thật có nhưng bản vẽ thiếu / chưa thể hiện
*(Các thẻ, nút hoặc nhãn trích từ `web/src/views/kpi/` không xuất hiện trong `kpi.html`)*
- `Điểm`
- `Điểm chuẩn`
- `Điểm chuẩn mặc định`
- `Điểm KPI tối đa`
- `Điểm năm`
- `Điểm tiêu chuẩn chung tối đa`
- `Điểm tối đa`
- `Độ khó mặc định (%)`
- `Đồng nghiệp`
- `Hạn nộp`
- `Hành vi`
- `Hệ số độ khó`
- `Họ và tên`
- `Hoàn thành`
- `Hoàn thành nhiệm vụ`
- `Hoàn thành tốt`
- `Ẩn (nhóm dưới 5 người)`
- `Bạn chưa có phiếu đánh giá nào.`
- `Bảng chấm điểm`
- `Bảng chưa có công việc nào.`

### 3.3. Chỗ hai bên khác nhau về cấu trúc / độ phủ
- **Thẻ chính trên màn thật (`*View.vue`):**
- *(Chưa trích được nhãn thẻ tự động — đối chiếu chi tiết trong `KpiAnnualDetail.vue, KpiAnnualEvalPrint.vue, KpiAnnualListPrint.vue, KpiAnnualTab.vue, KpiCatalog.vue, KpiCompareTab.vue, KpiConfirm.vue, KpiEvalPrint.vue, KpiEvaluation.vue, KpiHomeTab.vue, KpiMatrixTab.vue, KpiPeer.vue, KpiPeriodDetail.vue, KpiPeriodsTab.vue, kpiPrintConstants.js, ... (+10 tệp)`)*
- **Độ chênh độ sâu:** giao diện thật hiện gồm **25 tệp** thành phần (tách bảng, biểu mẫu, ngăn chi tiết, báo cáo/in ấn...), trong khi bản vẽ `kpi.html` chỉ có **120 dòng** HTML tĩnh.
- **Khuyến nghị xử lý (chưa sửa trong đợt này):** **Thay mới hoặc bỏ (chỉ là khung 120 dòng)**. Nếu giữ lại để trình diễn ngoại tuyến, cần gỡ `@import` Google Fonts.
