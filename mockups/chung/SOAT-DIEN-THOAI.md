# Soát hiển thị trên điện thoại (bề ngang 375px) — toàn bộ 46 mockup

> Lập ngày **30/12/2026** (Đợt dài 8 — Việc 2).  
> **Nguyên tắc:** **không** viết lại thành bản điện thoại riêng; chỉ sửa các điểm gãy thật ở bề ngang
> **375px** để tránh cuộn ngang toàn trang, tránh tràn chữ, bảng rộng cuộn riêng trong khung, và giữ
> vùng bấm `≥ 44px`.

---

## 1. Bốn tiêu chí kiểm trên **46 / 46 mockup**

1. **Meta viewport & thu lưới 1 cột:** có `<meta name="viewport" content="width=device-width, initial-scale=1.0">` và `@media (max-width: ...)` co thanh bên + lưới nhiều cột thành 1 cột trên 375px.
2. **Không tràn ngang toàn trang / không tràn chữ:** không có `width` hoặc `min-width` cố định `> 320px` trên khung/ô nhập, các thanh `.topbar`/`.panel-head`/`.actions-cell` có `flex-wrap: wrap`, mã/tên miền/email dài có `overflow-wrap: anywhere`.
3. **Bảng rộng xử lý an toàn:** mọi `<table>` nằm trong khung `.table-wrap` / `.gantt-wrap` có `overflow-x: auto`; không để cột `sticky` quá rộng che quá nửa màn 375px.
4. **Vùng bấm ≥ 44px trên di động:** `.btn`, `.btn-sm`, `.nav-item`, `.step-row`, `.input`, `.select` giữ `min-height: 44px`, thanh điều hướng ngang trên màn hẹp cuộn riêng (`overflow-x: auto`) và cách `gap: 8px`.

---

## 2. Kết quả & các chỗ thật đã sửa

| Tệp | Chỗ gãy thật ở 375px | Đã sửa |
|---|---|---|
| `mockups/chung/tokens.css` *(áp chung 46 tệp)* | Thiếu lớp phòng tràn chữ/SVG/ô nhập và khoảng cách `gap: 8px` ở `@media (max-width: 480px)` | Thêm nền di động: `img, svg { max-width: 100%; }`, `.table-wrap, .gantt-wrap { max-width: 100%; overflow-x: auto; -webkit-overflow-scrolling: touch; }`, và khối `@media (max-width: 480px)` (`h1 18px`, `overflow-wrap: anywhere`, `.input/.select max-width: 100%`, `.nav-list gap: 8px`) |
| `danh-ba-co-quan.html` | (1) `.kv-list` `140px minmax(0,1fr)` không co 1 cột; (2) `.input, .select` `min-width: 210px` quá rộng; (3) `.actions-cell` thiếu `flex-wrap: wrap` | Co `.kv-list` thành `1fr` và `.input/.select` về `min-width: 0; width: 100%` dưới `480px`; thêm `flex-wrap: wrap` cho `.actions-cell` |
| `cau-hinh-phan-he-co-quan.html` | `.panel-head` `display: flex` thiếu `flex-wrap: wrap` (tiêu đề và nút dễ chèn nhau trên 375px) | Thêm `flex-wrap: wrap` cho `.panel-head` |
| `dieu-khien-danh-sach-co-quan.html` | `.input` `min-width: 240px` dễ ép tràn hàng lọc ở 375px | Đặt `min-width: 0; width: 100%` dưới `480px` |
| `tables-dang-xem-gantt.html` | `.gantt-name` `width: 220px; position: sticky; left: 0;` che ~60% màn 375px, chỉ còn ~123px cho 8 tuần | Dưới `600px`, thu `.gantt-name` xuống `136px` và tắt `sticky` (`position: static`) để cuộn ngang xem trọn 8 tuần |

### 42 / 46 tệp không phát hiện lỗi gãy cục bộ riêng
`a6-{khai-ngay-nghi-le,moi-admin-dau-tien,nhap-danh-ba}.html`, `cau-hinh-khuon-{assets,automation,chat,dashboard,delegation,docs-esign,drive,goals,meetings,news,portal,requests,tables,tasks}.html`, `cay-vai-tro-phan-cap.html`, `dieu-khien-chi-tiet-co-quan.html`, toàn bộ 15 tệp `gap-*.html`, 3 tệp `qt-*.html`, `tables-{lien-ket-hai-chieu,quyen-dong-cot}.html`, `tao-co-quan-moi.html`, `ten-mien-co-quan.html`, `trinh-tu-tao-co-quan.html` *(vẫn được hưởng nền an toàn `480px` từ `tokens.css`)*.

---

## 3. Giới hạn kiểm chứng

- Đã kiểm bằng phân tích tĩnh CSS/HTML toàn bộ 46 tệp (`audit_mobile.py`, `audit_mobile_deep.py`, `audit_mobile_extra.py`); **chưa** chụp ảnh viewport 375px thực trên Chromium/iOS Safari/Android Chrome vì môi trường hiện tại không chạy trình duyệt headless.
