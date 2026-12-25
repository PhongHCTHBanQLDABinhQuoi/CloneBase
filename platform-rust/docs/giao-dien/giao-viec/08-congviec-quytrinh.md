# NHIỆM VỤ 8 — Công việc (14) + Quy trình (11)

Kho `D:\code banqlda\CloneBase`. Giao diện Vue 3 ở `platform-rust/web`. Máy chủ Rust/Axum: CHỈ ĐỌC.

    git -C "D:\code banqlda\CloneBase" worktree add -b fe/congviec-quytrinh "D:\code banqlda\CloneBase-cvqt" main

Danh sách việc: `platform-rust/docs/giao-dien/tasks.md` và `workflow.md`.

## A. Công việc (`tasks`) — phủ 64%
- Thao tác hàng loạt mới làm 2/6 nhóm.
- Thiếu HẲN nhóm "tùy biến danh sách": chọn cột hiển thị, nhóm theo, chế độ xem đã lưu —
  **các hàm cần thiết đã có sẵn trong `src/views/tasks/tasksShared.js`**, chỉ thiếu màn hình gọi tới.

## B. Quy trình (`workflow`) — phủ 82%
- Mất hẳn **bảng Kanban theo bước + kéo thả**: mỗi bước một cột, hiện số phiếu, số quá hạn, thời hạn bước.
- Dữ liệu biểu mẫu trong màn chi tiết bị **dàn phẳng** — không nhóm theo bước, không thấy dữ liệu từng bước.

## Bạn KHÔNG sở hữu
- Bản in A4 "PHIẾU XỬ LÝ CÔNG VIỆC THEO QUY TRÌNH" — **Nhiệm vụ 1 làm** (lớp in dùng chung). Đừng dựng lớp in riêng.
- `src/components/print/**` và `src/router/index.js`.

## Luật bắt buộc
- CHỈ sửa `platform-rust/web/src/views/tasks/**`, `src/views/workflow/**` và tệp api riêng của hai phân hệ.
  KHÔNG chạm `crates/**`, `server/**`, `public/**`, `.env`, `data/`.
- Kéo thả chỉ được phép làm đúng thao tác mà máy chủ cho phép: trước khi cho kéo một phiếu sang bước khác,
  đọc cờ quyền máy chủ trả cho phiếu đó. **Người đang xử lý mới được chuyển tiếp**, và **bước cuối phải dùng
  `/complete` chứ không `/forward`** — sai là máy chủ trả 403/400.
- Kéo thả phải có đường lùi: máy chủ từ chối thì trả thẻ về chỗ cũ và báo rõ lý do, không để lệch hiển thị.
- Không thêm phụ thuộc — kéo thả dùng HTML5 drag-and-drop sẵn có, KHÔNG cài thư viện kéo thả.
- Không bịa dữ liệu. Không `console.log` dữ liệu.

## Thử
Bản mẫu ở `http://127.0.0.1:8180` (2 dự án, 33 công việc, 9 hồ sơ quy trình).
Tài khoản `data-demo/TAI-KHOAN-MAU.txt`. **TUYỆT ĐỐI KHÔNG gọi cổng 8080 / 8081.**
Bắt gói tin xác nhận payload đúng lược đồ — phân hệ `tasks` vừa có 6 lỗi sai tên trường, đừng lặp lại.
Thử kéo thả bằng 2 vai: người đang xử lý bước đó, và người KHÔNG có quyền (phải bị chặn êm, không vỡ giao diện).

## Xong thì
`npm run build` sạch, commit tiếng Việt không dấu, `git push -u origin fe/congviec-quytrinh`, KHÔNG merge `main`.
