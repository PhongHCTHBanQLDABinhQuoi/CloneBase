# NHIỆM VỤ 7 — Bảng điều hành tùy biến (màn hình mới, ~17 việc)

Kho `D:\code banqlda\CloneBase`. Giao diện Vue 3 ở `platform-rust/web`. Máy chủ Rust/Axum: CHỈ ĐỌC.

    git -C "D:\code banqlda\CloneBase" worktree add -b fe/bang-dieu-hanh "D:\code banqlda\CloneBase-bdh" main

Danh sách việc: `platform-rust/docs/giao-dien/dashboard.md` (60 chức năng, phủ 51% — thấp thứ nhì).

## Việc
Giao diện mới **mất hẳn Bảng điều hành tùy biến** — người dùng tự tạo bảng, chọn ô số liệu, sắp xếp,
chia sẻ — trong khi **máy chủ đã có đủ 5 tuyến**. Dựng lại hai màn hình: danh sách bảng (`/dashboard/boards`)
và chi tiết một bảng (`/dashboard/boards/:id`).

Đọc 5 tuyến đó ở `crates/platform-web/src/dashboard*.rs` để biết đúng tên trường, kiểu dữ liệu và
cờ quyền máy chủ trả. **Đừng đoán tên trường** — đợt trước có 15 lỗi chỉ vì sai tên trường.

Còn lại trong `dashboard.md`: xoay nhãn trục hoành khi có hơn 7 phòng, co bề rộng biểu đồ theo cột lưới.

## Bạn KHÔNG sở hữu
- Việc đưa bộ lọc `?preset=&from=&to=&dept=` lên địa chỉ — **Nhiệm vụ 2 làm**. Đừng đụng.
- `src/router/index.js` do Nhiệm vụ 2 sở hữu. Hai tuyến mới của bạn: **chỉ THÊM vào cuối danh sách**,
  rồi `git rebase origin/fe/dia-chi` trước khi push nếu nhánh đó đã có.
- Ưu tiên tạo **tệp mới** trong `src/views/dashboard/` thay vì sửa màn hình tổng quan sẵn có,
  để không chồng việc với Nhiệm vụ 2.

## Luật bắt buộc
- CHỈ sửa `platform-rust/web/**`. KHÔNG chạm `crates/**`, `server/**`, `public/**`, `.env`, `data/`.
- Ô số liệu có thể lấy từ phân hệ có dữ liệu cá nhân (nhân sự, lương). Giao diện **chỉ hiển thị đúng
  những gì máy chủ trả**; trường nào máy chủ che thì giữ nguyên cách che, không suy ra con số bị che.
- Bảng chia sẻ được: quyền xem do máy chủ quyết, không tự quyết ở trình duyệt.
- Không bịa dữ liệu, không ô số liệu nào gắn số cứng. Thiếu tuyến thì ghi `docs/giao-dien/THIEU-API.md`.
- Không thêm phụ thuộc — biểu đồ dùng đúng cách màn hình tổng quan hiện tại đang dùng.
- Không `console.log` dữ liệu.

## Thử
Bản mẫu ở `http://127.0.0.1:8180`, tài khoản `data-demo/TAI-KHOAN-MAU.txt`.
**TUYỆT ĐỐI KHÔNG gọi cổng 8080 / 8081.** Thử 2 vai: giám đốc (xem toàn bộ) và chuyên viên.

## Xong thì
`npm run build` sạch, commit tiếng Việt không dấu, `git push -u origin fe/bang-dieu-hanh`, KHÔNG merge `main`.
