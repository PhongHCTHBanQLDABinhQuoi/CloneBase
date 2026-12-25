# NHIỆM VỤ 2 — Trạng thái trên địa chỉ + liên kết sâu còn gãy (giao Antigravity)

Kho: `D:\code banqlda\CloneBase` — CloneBase, dựng lại Base.vn cho Ban QLDA ĐTXD phường Bình Quới.
Giao diện Vue 3 ở `platform-rust/web`. Máy chủ Rust/Axum (CHỈ ĐỌC, không sửa).

Tạo worktree riêng rồi làm trong đó:
    git -C "D:\code banqlda\CloneBase" worktree add -b fe/dia-chi "D:\code banqlda\CloneBase-diachi" main

## Vì sao
Giao diện cũ gửi được liên kết tới "đúng màn hình, đúng bộ lọc, đúng trang". Giao diện mới mất hết khi F5
và không chia sẻ được cho đồng nghiệp. Ngoài ra vài liên kết sâu máy chủ gửi trong thông báo đang trỏ
vào hư không.

## Việc
1) Dựng một composable dùng chung (ví dụ `src/composables/useUrlState.js`): đồng bộ bộ lọc ↔ query string,
   dùng `router.replace` chứ KHÔNG `push` (để không rác lịch sử duyệt), bỏ qua giá trị rỗng/mặc định.
2) Áp cho 5 phân hệ (CHỈ 5 phân hệ này):
   - `admin`: bộ lọc lên địa chỉ
   - `booking`: `kind` + `date` (gửi được liên kết một tuần cụ thể)
   - `dashboard`: `preset` / `from` / `to` / `dept`
   - `portal`: `view` (tháng/tuần) + `date`
   - `automation`: bộ lọc tab Nhật ký thực thi
3) Sửa các liên kết sâu còn gãy (bạn SỞ HỮU `src/router/index.js`, nhiệm vụ khác không đụng):
   - **`/assets/code/<mã>`** — tem QR dán trên tài sản trỏ tới đây nhưng giao diện mới KHÔNG có tuyến này,
     nên quét tem không mở được tài sản. Thêm tuyến, tra mã rồi mở đúng tài sản.
   - `/training/learn/{id}` và `/recruit/plans/{id}` — máy chủ gửi thông báo tới đây nhưng màn hình không nhận.

## Luật bắt buộc
- CHỈ sửa trong `platform-rust/web/**`. KHÔNG chạm `crates/**`, `server/**`, `public/**`, `.env`, `data/`, `data-demo/`.
- KHÔNG chạm 5 phân hệ có dữ liệu cá nhân: `hrm`, `payroll`, `citizen`, `gpmb`, `ipm`.
- KHÔNG chạm `src/components/print/**`, `workflow`, `meetings`, `kpi`, `timeoff`, `recruit`, `docs`, `tables`
  (các nhiệm vụ khác đang sở hữu).
- Tuyến mới vẫn phải qua guard đăng nhập sẵn có. Quyền do máy chủ quyết, không tự suy diễn ở trình duyệt.
- Tham số trên địa chỉ là dữ liệu KHÔNG tin được: chỉ nhận đường dẫn nội bộ, chặn `//máy-khác` và `http://`.
  Xem hàm `safeRedirect()` sẵn có trong `src/router/index.js` làm mẫu.
- Không thêm phụ thuộc. Không `console.log` dữ liệu. Không bịa dữ liệu.

## Thử
Bản mẫu dữ liệu GIẢ ở `http://127.0.0.1:8180` — tài khoản `data-demo/TAI-KHOAN-MAU.txt`.
**TUYỆT ĐỐI KHÔNG gọi cổng 8080 / 8081** (hệ thống THẬT).
Với mỗi phân hệ: đặt bộ lọc → F5 → phải giữ nguyên; chép địa chỉ sang tab khác → phải ra đúng màn hình đó.

## Xong thì
`cd platform-rust/web && npm run build` phải sạch.
Commit tiếng Việt không dấu, `git push -u origin fe/dia-chi`. KHÔNG merge vào `main`.
Đổi trạng thái các dòng đã làm trong `docs/giao-dien/<phân hệ>.md` thành **Có**.
