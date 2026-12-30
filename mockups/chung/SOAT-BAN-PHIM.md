# Soát điều hướng bàn phím — toàn bộ 46 mockup

> Lập ngày **30/12/2026** (Đợt dài 8 — Việc 1).  
> Kiểm đủ **46 / 46** tệp `mockups/*.html` và `mockups/chung/tokens.css` theo 4 tiêu chí bàn phím
> (đo tương phản vòng lấy nét bằng phép tính WCAG 2.1 thật, ngưỡng tối thiểu **3.0:1** cho chỉ báo
> không phải chữ).

---

## 1. Đo tương phản vòng lấy nét `:focus-visible` (trước và sau)

Toàn bộ `tokens.css` và **46/46 tệp HTML** trước đây khai:
`:focus-visible { outline: none; box-shadow: var(--focus-ring); }` — trong đó
`--focus-ring` chỉ là lớp mờ `rgba(3, 105, 161, 0.22)` (chế độ sáng) / `rgba(56, 189, 248, 0.30)`
(chế độ tối) **và `outline: none` làm mất hẳn vòng lấy nét ở chế độ Tương phản cao Windows**.

| Chế độ / Nền | Trước khi sửa (màu trộn) | Tỷ lệ cũ | Sau khi sửa (`outline: 2px solid`, `offset: 2px`) | Tỷ lệ mới |
|---|---|---:|---|---:|
| Sáng — trên `--surface` (`#ffffff`) | `#c8deea` | **1.39:1 (TRƯỢT)** | `#0369a1` | **5.93:1 (ĐẠT)** |
| Sáng — trên `--bg` (`#f1f5f9`) | `#bdd6e6` | **1.38:1 (TRƯỢT)** | `#0369a1` | **5.42:1 (ĐẠT)** |
| Sáng — trên `--surface-2` (`#f8fafc`) | — | — | `#0369a1` | **5.67:1 (ĐẠT)** |
| Sáng — trên `--brand` thanh bên (`#0f172a`) | `#0c2944` | **1.20:1 (TRƯỢT)** | `#38bdf8` *(luật `.sidebar :focus-visible`)* | **8.33:1 (ĐẠT)** |
| Tối — trên `--surface` (`#0f172a`) | `#1b4968` | **1.87:1 (TRƯỢT)** | `#38bdf8` | **8.33:1 (ĐẠT)** |
| Tối — trên `--bg` (`#0b1120`) | `#184561` | **1.85:1 (TRƯỢT)** | `#38bdf8` | **8.79:1 (ĐẠT)** |
| Tối — trên `--surface-2` (`#1e293b`) | — | — | `#38bdf8` | **6.83:1 (ĐẠT)** |
| Tối — trên `--brand` (`#020617`) | — | — | `#38bdf8` | **9.42:1 (ĐẠT)** |

*(Lưu ý: ở chế độ sáng trên thanh bên tối `--brand`, nếu dùng `#0369a1` thì chỉ đạt `3.01:1` sát
ngưỡng; đã thêm riêng `.sidebar :focus-visible { outline-color: #38bdf8; }` để đạt `8.33:1`.)*

---

## 2. Kết quả 4 tiêu chí trên toàn bộ **46 / 46 mockup**

| Tiêu chí | Trước khi sửa | Sau khi sửa |
|---|---|---|
| **1. Vòng lấy nét `:focus-visible` nhìn thấy rõ** (không `outline: none` bỏ trống) | **46/46 tệp** + `tokens.css` dùng `outline: none` + `box-shadow` mờ `1.20–1.87:1` | **0/46 lỗi** — toàn bộ dùng `outline: 2px solid var(--accent); outline-offset: 2px;` (+ `#38bdf8` trong `.sidebar`) |
| **2. Thứ tự Tab tự nhiên, không `tabindex` dương** | **0/46 tệp vi phạm** *(không có lỗi — ghi thẳng)* | **0/46 lỗi** |
| **3. Phần tử bấm được phải là `<button>` / `<a>`** (không `<div onclick>` hoặc `div` gắn listener click) | **1/46 tệp lỗi:** `tables-dang-xem-gantt.html` tạo `<div class="bar">` gắn `addEventListener("click")` | **0/46 lỗi** — đã đổi sang `<button type="button" class="bar">` kèm `aria-pressed`, `aria-label`, cao `44px` |
| **4. Thẻ `<th>` có thuộc tính `scope` đúng** | **16/46 tệp lỗi** (tổng **89** thẻ `<th>` thiếu `scope`) | **0/46 lỗi** — đã gắn `scope="col"` cho toàn bộ 89 thẻ `<th>` |

---

## 3. Phân loại từng tệp (đủ 46 tệp)

### A. Sửa cả vòng lấy nét, phần tử bấm được VÀ `<th>` thiếu `scope` (1 tệp)
- `tables-dang-xem-gantt.html` — đổi `<div class="bar">` → `<button type="button" class="bar">` (`.track`/`.bar` nâng `44px`, có `aria-pressed` & `aria-label`) + gắn `scope="col"` cho 2 thẻ `<th>` + sửa `:focus-visible`.

### B. Sửa vòng lấy nét VÀ bổ sung `scope="col"` cho `<th>` (15 tệp — 87 thẻ `<th>`)
- `gap-admin-nhap-phong-ban.html` (5 `th`) · `gap-assets-trang-thai-hanh-dong.html` (11 `th`) · `gap-automation-suc-khoe-luong.html` (6 `th`) · `gap-booking-muc-dich-acl.html` (7 `th`) · `gap-chat-dong-kenh-all.html` (5 `th`) · `gap-docs-luu-ban-cung.html` (7 `th`) · `gap-goals-thu-vien-metric.html` (6 `th`) · `gap-meetings-nhom-cuoc-hop.html` (4 `th`) · `gap-onboarding-truong-mau-email.html` (6 `th`) · `gap-portal-bo-cuc-cong.html` (4 `th`) · `gap-training-ngan-hang-cau-hoi.html` (5 `th`) · `qt-danh-sach-co-quan.html` (6 `th`) · `qt-suc-khoe-co-quan.html` (6 `th`) · `tables-lien-ket-hai-chieu.html` (4 `th`) · `tables-quyen-dong-cot.html` (5 `th`).

### C. Không có lỗi `tabindex`, `div onclick` hay `<th>` — chỉ thay `:focus-visible` mờ (30 tệp)
- `a6-khai-ngay-nghi-le.html`, `a6-moi-admin-dau-tien.html`, `a6-nhap-danh-ba.html`,
  `cau-hinh-khuon-{assets,automation,chat,dashboard,delegation,docs-esign,drive,goals,meetings,news,portal,requests,tables,tasks}.html`,
  `cau-hinh-phan-he-co-quan.html`, `cay-vai-tro-phan-cap.html`, `danh-ba-co-quan.html`,
  `dieu-khien-{chi-tiet,danh-sach}-co-quan.html`,
  `gap-{drive-chia-se-da-chieu,requests-de-xuat-direct,tasks-nhan-ban-du-an,workflow-lich-rieng-nhan-vien}.html`,
  `qt-tao-co-quan-moi.html`, `tao-co-quan-moi.html`, `ten-mien-co-quan.html`, `trinh-tu-tao-co-quan.html`.

---

## 4. Giới hạn kiểm chứng

- Đã đo bằng phép tính tương phản WCAG 2.1 thật và phân tích tĩnh DOM/CSS/JS; **chưa** kiểm bằng thao
  tác nhấn `Tab` thực tế trên Chromium hoặc trình đọc màn hình NVDA/JAWS.
- Chưa thêm liên kết *Bỏ qua menu (skip-link)* (`0/46` tệp) — ghi nhận là điểm cải tiến nhỏ tùy chọn
  cho đợt sau nếu cần.
