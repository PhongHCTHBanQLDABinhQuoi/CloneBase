# GÓI 1 — Nền tảng làm việc: Cổng, Bảng điều hành, Trò chuyện

**26 mục** (`portal` 8 · `dashboard` 8 · `chat` 10) — trong đó **5 mức Cao**.
Đọc `00-LUAT-CHUNG.md` trước. Nhánh: `blk/nen-tang`.

    git -C "D:\code banqlda\CloneBase" worktree add -b blk/nen-tang "D:\code banqlda\CloneBase-blk1" main

## Vì sao gói này đứng đầu
Đây là thứ người dùng **nhìn thấy đầu tiên mỗi sáng**, và cũng là thứ làm Lark "trông gọn" còn hệ
thống của ta thì bày hết 29 phân hệ ra trước mặt. Làm xong gói này thì cảm giác "thiếu so với Lark"
giảm nhiều nhất trên mỗi giờ công bỏ ra.

## Mức Cao — làm trước, trọn vẹn
1. **Kho ứng dụng theo vai trò** — lưới 29 phân hệ gom theo 4 nhóm nghiệp vụ, **tự ẩn phân hệ người
   đó không có quyền**. Phần ẩn phải do **máy chủ** quyết (trả danh sách phân hệ được phép), không
   phải giao diện tự lọc — giao diện tự lọc là lộ cấu trúc tổ chức cho người không có quyền.
2. **Ghim lối tắt phân hệ** — 6–8 ứng dụng hay dùng lên đầu trang, lưu theo từng người.
3. **Trung tâm "Cần bạn xử lý"** — gộp 4 nhóm việc khẩn của cá nhân vào **một lần gọi máy chủ**
   (đề xuất chờ duyệt, phiếu quy trình chờ bước, đơn nghỉ chờ duyệt, việc quá hạn). Một lần gọi, không
   phải 4 lần — đây là trang chủ, mở nhiều nhất trong ngày.
4. **Widget tiến độ dự án / giải ngân vốn** trên bảng điều hành (lấy từ `ipm`, `gpmb`, Bảng dữ liệu).
5. **Widget chỉ số KPI xếp loại** A/B/C/D theo phòng, xu hướng 4 quý.

## Mức Vừa và Thấp
14 mục `chat` (chỉ 2 Vừa, 8 Thấp — phần lớn là tiện nghi: ghim tin, trích dẫn, thả cảm xúc, tìm trong
hội thoại) và phần còn lại của `portal`/`dashboard`. Xem §4 của `portal.md`, `dashboard.md`, `chat.md`.

## Lưu ý riêng
- `/api/home/summary` và `/api/notifications/*` **hiện còn ở Node**, không có cờ tắt. Gói này đụng
  thẳng vào đó. Nếu phải sửa, **sửa cả Node lẫn Rust cho khớp từng chữ**, nếu không GATE báo lệch.
- Nút chat nổi ở mọi trang (nếu làm) chỉ được chèn **một dòng** vào `AppShell.vue`.
