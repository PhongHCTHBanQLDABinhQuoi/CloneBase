# Kiểu in ra giấy (`@media print`) — toàn bộ 46 mockup

> Lập ngày **30/12/2026** (Đợt dài 8 — Việc 4).  
> Cơ quan nhà nước **in thật** công văn, phiếu trình, biên bản, báo cáo và sổ theo dõi ra giấy A4.

---

## 1. Quy tắc in chuẩn đã áp dụng

Đã thêm nền `@media print` dùng chung vào `mockups/chung/tokens.css` (bảo vệ an toàn cho mọi tệp)
và thêm khối `@media print` riêng (`@page size: A4 ...`) vào **14 màn văn bản / công văn / báo cáo /
biên bản / bảng kiểm**:

- **Ẩn điều hướng & nút bấm:** `.sidebar`, `.topbar-actions`, `.ui-state-bar`, `button`, `.btn`, `.btn-sm`, `.no-print` (`display: none`).
- **Chữ đen trên nền trắng:** `html, body, .card, .topbar, th, td, .badge, .rule-banner` dùng `#000` / `#fff`, bỏ `box-shadow`.
- **Không cắt ngang bảng & lặp đầu bảng:** `tr, .card { break-inside: avoid; }`, `thead { display: table-header-group; }`, `.table-wrap, .gantt-wrap { overflow: visible; }`, `table { min-width: 0; width: 100%; }`.
- **Hiện địa chỉ liên kết khi in:** `a[href]:not([href^="#"]):not([href^="javascript:"])::after { content: " (" attr(href) ")"; }`.

---

## 2. Danh sách **14 màn đã có kiểu in chuyên biệt**

| # | Tệp | Khổ A4 | Lý do in ra giấy | Tùy chỉnh riêng |
|---:|---|---|---|---|
| 1 | `gap-docs-luu-ban-cung.html` | Dọc | Sổ theo dõi vị trí bản cứng công văn đến/đi | Chuẩn nền A4 dọc |
| 2 | `cau-hinh-khuon-docs-esign.html` | Dọc | Quy chế mẫu văn bản & ký số nội bộ | Chuẩn nền A4 dọc |
| 3 | `gap-meetings-nhom-cuoc-hop.html` | Dọc | Danh sách nhóm họp, thành phần & biên bản định kỳ | Chuẩn nền A4 dọc |
| 4 | `cau-hinh-khuon-meetings.html` | Dọc | Thể thức giấy mời, biên bản, kết luận in A4 | Chuẩn nền A4 dọc |
| 5 | `gap-requests-de-xuat-direct.html` | Dọc | Phiếu đề xuất tự do (in trình ký, lưu hồ sơ) | Chuẩn nền A4 dọc |
| 6 | `cau-hinh-khuon-requests.html` | Dọc | Quy tắc mẫu đề xuất & cấp phê duyệt | Chuẩn nền A4 dọc |
| 7 | `cau-hinh-khuon-dashboard.html` | **Ngang** | Báo cáo bảng điều hành nhiều cột | A4 ngang để không bóp cột |
| 8 | `cau-hinh-khuon-goals.html` | Dọc | Cấu hình mục tiêu OKR & báo cáo kỳ | Chuẩn nền A4 dọc |
| 9 | `gap-goals-thu-vien-metric.html` | Dọc | Thư viện chỉ số Metric (báo cáo đo lường) | Chuẩn nền A4 dọc |
| 10 | `gap-assets-trang-thai-hanh-dong.html` | **Ngang** | Sổ trạng thái & biến động tài sản công (11 cột) | A4 ngang cho bảng rộng |
| 11 | `tables-dang-xem-gantt.html` | **Ngang** | Báo cáo tiến độ 8 tuần (biểu đồ Gantt) | Ẩn thanh chỉnh ngày; bỏ `sticky`; thanh in xám nhạt viền đen để tiết kiệm mực |
| 12 | `qt-suc-khoe-co-quan.html` | **Ngang** | Báo cáo vận hành `/health`, RAM, sao lưu các cơ quan | A4 ngang cho bảng giám sát |
| 13 | `qt-danh-sach-co-quan.html` | **Ngang** | Danh sách siêu dữ liệu cơ quan (bàn giao quản trị) | A4 ngang; **ẩn cột nút thao tác cuối bảng** |
| 14 | `trinh-tu-tao-co-quan.html` | Dọc | Bảng kiểm 12 bước đưa cơ quan mới vào vận hành | Ẩn thanh lọc để in đủ 12 bước |

---

## 3. Danh sách **32 màn không cần kiểu in riêng** *(và vì sao)*

Tất cả vẫn thừa hưởng nền `@media print` an toàn trong `tokens.css` (không vỡ giấy nếu ai lỡ bấm
`Ctrl+P`), nhưng **không cần** bố cục in riêng vì bản chất là thao tác tương tác trên màn hình:

- **Nhập liệu / khởi tạo một lần (7):** `tao-co-quan-moi.html`, `qt-tao-co-quan-moi.html`, `a6-moi-admin-dau-tien.html`, `a6-nhap-danh-ba.html`, `a6-khai-ngay-nghi-le.html`, `gap-admin-nhap-phong-ban.html`, `ten-mien-co-quan.html` — là wizard, nhập CSV hoặc gắn tên miền, không phải tài liệu lưu hồ sơ giấy.
- **Điều khiển / phân quyền / danh bạ sống (6):** `dieu-khien-danh-sach-co-quan.html`, `dieu-khien-chi-tiet-co-quan.html`, `danh-ba-co-quan.html`, `cau-hinh-phan-he-co-quan.html`, `cay-vai-tro-phan-cap.html`, `tables-quyen-dong-cot.html` — dữ liệu điều hành thay đổi liên tục, thao tác trực tiếp trên web *(riêng `qt-danh-sach-co-quan.html` đã có bản in bảng bàn giao)*.
- **Cấu hình khuôn tương tác thuần (9):** `cau-hinh-khuon-{assets,automation,chat,delegation,drive,news,portal,tables,tasks}.html` — màn bật/tắt công tắc và JSON cấu hình kỹ thuật; bản nghiệp vụ tương ứng (`gap-assets-*`, `tables-dang-xem-gantt`) đã có bản in.
- **Thao tác cộng tác / cài đặt chuyên biệt (10):** `tables-lien-ket-hai-chieu.html`, `gap-automation-suc-khoe-luong.html`, `gap-booking-muc-dich-acl.html`, `gap-chat-dong-kenh-all.html`, `gap-drive-chia-se-da-chieu.html`, `gap-onboarding-truong-mau-email.html`, `gap-portal-bo-cuc-cong.html`, `gap-tasks-nhan-ban-du-an.html`, `gap-training-ngan-hang-cau-hoi.html`, `gap-workflow-lich-rieng-nhan-vien.html` — là cài đặt kênh chat, chia sẻ kho tệp, mẫu email, nhân bản dự án hoặc lịch làm việc cá nhân, không phải văn bản/biên bản/báo cáo in ký.

---

## 4. Giới hạn kiểm chứng

- Đã kiểm cú pháp CSS và sự hiện diện của đủ quy tắc `@media print` trong `tokens.css` và 14/14 HTML;
  **chưa** xuất PDF in thử trực tiếp từ hộp thoại Print của Chromium để kiểm ngắt trang thực tế.
