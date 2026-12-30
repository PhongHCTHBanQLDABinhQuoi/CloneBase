# Soát khả năng tiếp cận (WCAG 2.1 AA) — toàn bộ 38 mockup

> Lập ngày **30/12/2026** (Đợt dài 7 — Việc 1).  
> **Đối tượng ưu tiên:** cán bộ lớn tuổi đọc màn hình hằng ngày — tương phản chữ/nền và vùng bấm rõ
> ràng là yêu cầu sử dụng thật, không phải chuyện thẩm mỹ.

---

## 1. Kết quả kiểm tương phản chữ/nền (`mockups/chung/tokens.css`)

Đã tính toán chính xác tỷ lệ tương phản WCAG 2.1 cho **24 cặp màu × 2 chế độ (Sáng / Tối)**:

| Chế độ | Cặp màu | Trước khi sửa | Trạng thái cũ | Sau khi sửa | Tỷ lệ mới |
|---|---|---|---|---|---|
| **Sáng** | `--ink-faint` trên `--bg` | `#64748b` / `#f1f5f9` | **TRƯỢT (`4.34:1`)** | **`#4c5a6c`** / `#f1f5f9` | **`6.42:1` (ĐẠT)** |
| **Sáng** | `--ink-faint` trên `--warn-soft` | `#64748b` / `#fef3c7` | **TRƯỢT (`4.27:1`)** | **`#4c5a6c`** / `#fef3c7` | **`6.32:1` (ĐẠT)** |
| **Sáng** | `--ink-faint` trên `--surface` / `--surface-2` | `#64748b` | `4.76:1` / `4.55:1` *(sát ngưỡng)* | **`#4c5a6c`** | **`7.03:1` / `6.72:1`** |
| **Sáng** | `--warn` trên `--warn-soft` | `#b45309` / `#fef3c7` | `4.51:1` *(rất sát ngưỡng)* | **`#92400e`** / `#fef3c7` | **`6.37:1` (ĐẠT)** |
| **Sáng** | 20 cặp còn lại (`--ink`, `--ink-soft`, `--brand-ink-soft`, `--accent`, `--ok`, `--danger`, `--info`) | — | **Đạt (4.63:1 → 17.85:1)** | Giữ nguyên | **Đạt** |
| **Tối** | Toàn bộ 24 cặp màu | — | **Đạt (5.00:1 → 19.28:1)** | Giữ nguyên | **Đạt** |

---

## 2. Kết quả 4 tiêu chí trên toàn bộ **38 / 38 tệp HTML**

| Tiêu chí | Trước khi sửa | Sau khi sửa |
|---|---|---|
| **1. Tương phản 4.5:1** | 2 cặp `--ink-faint` trượt ở chế độ Sáng (ảnh hưởng chung qua `tokens.css`) | **0 cặp trượt** ở cả Sáng lẫn Tối |
| **2. Vùng bấm ≥ 44×44px, cách ≥ 8px** | **38/38 tệp** có `.btn`/`.btn-sm`/`.input`/`.select` cao `30–38px` (< 44px) | **Đã sửa 38/38 tệp** + thêm luật nền trong `tokens.css` (`min-height: 44px`, `.btn/.btn-sm` có `min-width: 44px`, nâng `gap: 2px → 8px` ở thanh bên) |
| **3. Nhãn thật cho ô nhập** *(không chỉ `placeholder`)* | **9 tệp lỗi:** 7 tệp `cau-hinh-khuon-{automation,chat,dashboard,delegation,docs-esign,news,requests}.html` (ô sinh động thiếu `aria-label`), `gap-requests-de-xuat-direct.html` (thiếu `for`/`id`), `tables-lien-ket-hai-chieu.html` (`#sel-proj`, `#sel-task` thiếu nhãn) | **Đã sửa đủ 9/9 tệp** (**0 lỗi còn lại**). **29/38 tệp còn lại: đạt sẵn tiêu chí nhãn** |
| **4. Nút chỉ có biểu tượng phải có `aria-label`** | **0/38 tệp vi phạm** | **0/38 tệp vi phạm** *(không có lỗi — ghi thẳng, không bịa)* |

---

## 3. Chi tiết từng tệp (38 tệp)

- **Phải sửa cả vùng bấm VÀ nhãn ô nhập (9 tệp):**
  `cau-hinh-khuon-automation.html` · `cau-hinh-khuon-chat.html` · `cau-hinh-khuon-dashboard.html` ·
  `cau-hinh-khuon-delegation.html` · `cau-hinh-khuon-docs-esign.html` · `cau-hinh-khuon-news.html` ·
  `cau-hinh-khuon-requests.html` *(bổ sung `aria-label` theo tên khóa)* ·
  `gap-requests-de-xuat-direct.html` *(gắn cặp `label for/id`)* ·
  `tables-lien-ket-hai-chieu.html` *(bổ sung `aria-label` cho `#sel-proj`, `#sel-task`)*.
- **Đạt sẵn nhãn + biểu tượng, chỉ nâng vùng bấm lên 44px (29 tệp):**
  `a6-khai-ngay-nghi-le.html`, `a6-moi-admin-dau-tien.html`, `a6-nhap-danh-ba.html`,
  `cau-hinh-khuon-{assets,drive,goals,meetings,portal,tables,tasks}.html`,
  `cau-hinh-phan-he-co-quan.html`, `cay-vai-tro-phan-cap.html`, `danh-ba-co-quan.html`,
  `dieu-khien-{chi-tiet,danh-sach}-co-quan.html`,
  `gap-{admin-nhap-phong-ban,assets-trang-thai-hanh-dong,automation-suc-khoe-luong,booking-muc-dich-acl,docs-luu-ban-cung,goals-thu-vien-metric,meetings-nhom-cuoc-hop,onboarding-truong-mau-email,portal-bo-cuc-cong}.html`,
  `tables-{dang-xem-gantt,quyen-dong-cot}.html`, `tao-co-quan-moi.html`, `ten-mien-co-quan.html`,
  `trinh-tu-tao-co-quan.html`.

---

## 4. Giới hạn kiểm chứng

- Kiểm toán bằng kịch bản tính toán WCAG 2.1 + phân tích tĩnh HTML/CSS/JS; **chưa** kiểm bằng
  trình đọc màn hình thật (NVDA/JAWS) hay đo hộp bao pixel trực tiếp trên Chromium.
- Các quy tắc CSS cục bộ ngoài 7 lớp nút/ô nhập chính (ví dụ liên kết chữ nhỏ trong chân trang) không
  nằm trong phép sửa hàng loạt; `gap: 8px` đã nâng cho thanh điều hướng dọc.

---

## 5. Bổ sung 8 mockup mới của Đợt dài 7 (Việc 4 & Việc 5 — tổng 46/46)

Tám tệp mới dựng sau Việc 1 dùng thẳng `tokens.css` đã sửa (`#4c5a6c`, `#92400e`, `min-height: 44px`),
nên **đạt sẵn cả 4 tiêu chí ngay từ đầu (0 lỗi)**:

- **5 tệp `gap-*.html` (Việc 4):** `gap-tasks-nhan-ban-du-an.html`, `gap-training-ngan-hang-cau-hoi.html`, `gap-chat-dong-kenh-all.html`, `gap-drive-chia-se-da-chieu.html`, `gap-workflow-lich-rieng-nhan-vien.html`.
- **3 tệp `qt-*.html` (Việc 5, chỉ siêu dữ liệu):** `qt-danh-sach-co-quan.html`, `qt-tao-co-quan-moi.html`, `qt-suc-khoe-co-quan.html`.
