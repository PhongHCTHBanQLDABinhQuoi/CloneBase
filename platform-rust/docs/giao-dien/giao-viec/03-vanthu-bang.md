# NHIỆM VỤ 3 — Văn thư (20 việc) + Bảng dữ liệu (7 việc)

Kho: `D:\code banqlda\CloneBase` — CloneBase, dựng lại Base.vn cho Ban QLDA ĐTXD phường Bình Quới.
Giao diện Vue 3 ở `platform-rust/web`. Máy chủ Rust/Axum (CHỈ ĐỌC, không sửa).

Tạo worktree riêng rồi làm trong đó:
    git -C "D:\code banqlda\CloneBase" worktree add -b fe/vanthu-bang "D:\code banqlda\CloneBase-vanthu" main

Danh sách việc chi tiết: `platform-rust/docs/giao-dien/docs.md` và `tables.md` — mọi dòng cột `/ui`
ghi **Thiếu** hoặc **Một phần**. Tổng hợp cả hệ thống ở `docs/giao-dien/CON-THIEU.md`.

## A. Văn thư (`docs`) — phủ 55%, thấp nhất hệ thống
Nặng nhất: **KHÔNG sửa được văn bản ở cả ba sổ** (đến / đi / nội bộ). Máy chủ đã có sẵn tuyến cập nhật
(`inUpdate` / `outUpdate` / `intUpdate`) nhưng chưa màn hình nào gọi. Kéo theo: không sửa được sau khi
ban hành, không có lịch sử sửa đổi.
Còn thiếu: khối "Ký điện tử nội bộ" (nút Trình ký cho từng tệp PDF dự thảo), gửi văn bản đã phát hành
qua thư điện tử kèm liên kết tải có hạn, in mục lục văn bản của hồ sơ (trang in NGANG, 7 cột).

## B. Bảng dữ liệu (`tables`) — phủ 91%
Nặng nhất: **không sửa được dữ liệu ngay trên lưới** — mất inline edit và mất bấm tiêu đề cột để sắp xếp,
nên nhập liệu hàng loạt phải mở ngăn kéo từng bản ghi. Bản cũ làm được: xem `public/js/modules/tables.js`.

## Luật bắt buộc
- CHỈ sửa trong `platform-rust/web/**`, và CHỈ hai phân hệ `docs` + `tables`.
  KHÔNG chạm `crates/**`, `server/**`, `public/**`, `.env`, `data/`, `data-demo/`.
- KHÔNG chạm `src/router/index.js`, `src/components/print/**` (nhiệm vụ khác sở hữu).
  Cần bản in mục lục văn bản thì chờ lớp in dùng chung của Nhiệm vụ 1, hoặc làm tạm trong phạm vi `docs`.
- Văn bản có mức độ mật: **trường nào máy chủ che thì giữ nguyên cách che**, không tự bỏ che.
- Tệp đang trình ký bị khóa xóa kể cả với quản trị — đừng thêm nút xóa cho những tệp đó.
- Quyền do máy chủ quyết; chỉ ẩn/hiện theo cờ máy chủ trả. Không tự suy diễn quyền ở trình duyệt.
- Không bịa dữ liệu. Thiếu tuyến API thì ghi `docs/giao-dien/THIEU-API.md`, đừng tự chế.
- Không thêm phụ thuộc. Không `console.log` dữ liệu.

## Thử
Bản mẫu dữ liệu GIẢ ở `http://127.0.0.1:8180` (có sẵn 5 văn bản đến, 5 đi, 2 nội bộ, 1 bảng dữ liệu).
Tài khoản `data-demo/TAI-KHOAN-MAU.txt`. **TUYỆT ĐỐI KHÔNG gọi cổng 8080 / 8081** (hệ thống THẬT).
Thử bằng ít nhất 2 vai: văn thư (`vanthu.mau`) và trưởng phòng (`tp.hcth`).
Bắt gói tin xác nhận payload đúng lược đồ máy chủ — đợt trước có 15 lỗi chỉ vì sai TÊN TRƯỜNG.

## Xong thì
`cd platform-rust/web && npm run build` phải sạch.
Commit tiếng Việt không dấu, `git push -u origin fe/vanthu-bang`. KHÔNG merge vào `main`.
Đổi trạng thái các dòng đã làm trong `docs/giao-dien/docs.md` và `tables.md` thành **Có**.
