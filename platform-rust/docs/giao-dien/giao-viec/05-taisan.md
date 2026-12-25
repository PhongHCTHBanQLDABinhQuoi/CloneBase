# NHIỆM VỤ 5 — Tài sản (`assets`, 49 việc — nhiều nhất hệ thống)

Kho `D:\code banqlda\CloneBase` (CloneBase — dựng lại Base.vn cho Ban QLDA ĐTXD phường Bình Quới).
Giao diện Vue 3 ở `platform-rust/web`. Máy chủ Rust/Axum: CHỈ ĐỌC, không sửa.

    git -C "D:\code banqlda\CloneBase" worktree add -b fe/taisan "D:\code banqlda\CloneBase-taisan" main

Danh sách việc: `platform-rust/docs/giao-dien/assets.md` — mọi dòng cột `/ui` ghi **Thiếu** (13) hoặc
**Một phần** (36). Đây là phân hệ nhiều việc nhất, phần lớn là "có nhưng khuyết", cột Ghi chú nói khuyết gì.

## Nghiệp vụ cần nhớ
Tài sản công: ghi tăng, cấp phát, bàn giao, thu hồi, điều chuyển, sửa chữa, thanh lý, kiểm kê, chốt hao mòn.
Biên bản kiểm kê và biên bản cấp phát là **sản phẩm giấy phải lưu**. Nếu cần bản in A4 thì chờ lớp in dùng
chung của Nhiệm vụ 1 (`src/components/print/`), đừng tự dựng lớp in thứ hai.

## Bạn KHÔNG sở hữu
- `src/router/index.js` — Nhiệm vụ 2 đang thêm tuyến `/assets/code/<mã>` cho tem QR. Đừng sửa tệp này.
- `src/components/print/**` — Nhiệm vụ 1 sở hữu.
Cần tuyến mới hay lớp in thì ghi vào báo cáo, đừng tự thêm.

## Luật bắt buộc
- CHỈ sửa `platform-rust/web/src/views/assets/**`, `src/api/assets*.js` và tệp riêng của phân hệ này.
  KHÔNG chạm `crates/**`, `server/**`, `public/**`, `.env`, `data/`, `data-demo/`.
- Quyền do máy chủ quyết. Cờ `perm.*` máy chủ trả sao thì ẩn/hiện vậy; không tự suy diễn ở trình duyệt.
  Riêng `perm.close` của đợt kiểm kê vừa được bổ sung ở máy chủ — dùng cờ đó, đừng tự tính lại.
- Không bịa dữ liệu. Thiếu tuyến API thì ghi `docs/giao-dien/THIEU-API.md` (đã biết: trường tùy biến cho
  tài sản chưa có ở máy chủ — đừng cố vá ở giao diện).
- `GET /api/assets/moves` chỉ trả tối đa 500 bản ghi — thiết kế màn hình theo giới hạn đó.
- Không thêm phụ thuộc. Không `console.log` dữ liệu.

## Thử
Bản mẫu dữ liệu GIẢ ở `http://127.0.0.1:8180` (6 tài sản, 1 biên bản cấp phát đã xác nhận).
Tài khoản `data-demo/TAI-KHOAN-MAU.txt`, mật khẩu trong `data-demo/ban-mau.json`.
**TUYỆT ĐỐI KHÔNG gọi cổng 8080 / 8081** (hệ thống THẬT).
Thử 2 vai: người quản lý tài sản và người chỉ được xem.
Bắt gói tin xác nhận payload đúng lược đồ máy chủ — đợt trước có 15 lỗi chỉ vì sai TÊN TRƯỜNG.

## Xong thì
`cd platform-rust/web && npm run build` sạch. Commit tiếng Việt không dấu,
`git push -u origin fe/taisan`. KHÔNG merge vào `main`. Đổi trạng thái các dòng đã làm trong
`docs/giao-dien/assets.md` thành **Có**.
