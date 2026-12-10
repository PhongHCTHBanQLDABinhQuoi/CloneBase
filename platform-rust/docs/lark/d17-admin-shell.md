# D17 · Đặc tả Vỏ UI Khu Quản trị (`d17-admin-shell`, non-PII)

> Bản thiết kế **thuần bố cục + nhãn + ô giả lập** cho khu vực Quản trị hệ thống (KHÔNG đọc `rbac.rs`/`scope.rs`, KHÔNG chứa danh tính nhân sự, email hay dữ liệu thật). Tuân thủ [`tokens.css`](tokens.css) và [`../../DESIGN.md`](../../DESIGN.md). Mockup: [`../../mockups/d17-admin-shell.html`](../../mockups/d17-admin-shell.html).

## 1. 4 Phân khu quản trị UI

1. **Người dùng (`users-shell`):** Bảng quản lý mã tài khoản mẫu (`USR-001`, `USR-002`) kèm ô che danh tính (`.slot-mask`), trạng thái hoạt động, nút đặt lại mật khẩu tạm (kích hoạt luồng `must_change_password` ở D15) và khóa/mở tài khoản.
2. **Ma trận Vai trò – Quyền (`rbac-matrix`):** Lưới ma trận kiểm quyền trực quan theo nhóm nghiệp vụ (`Bảng tin`, `Công việc`, `Đề xuất`, `Văn thư`) với 4 cột quyền chuẩn (`Xem`, `Tạo`, `Duyệt`, `Quản lý`) + hộp thoại chú thích nguyên tắc bảo mật *"Admin không tự ý vượt quyền per-object của các hồ sơ mật"*.
3. **Cây Phòng ban (`dept-tree`):** Cây phân cấp tổ chức Ban QLDA → Phòng chuyên môn → Tổ nghiệp vụ phục vụ resolve người duyệt mặc định.
4. **Nhật ký kiểm toán (`audit-log`):** Bảng nhật ký thao tác nhạy cảm (bọc `.table-wrap` chống tràn ngang) ghi thời điểm, mã vai trò thực hiện, hành động và kết quả (`200 OK` / `403 Denied`).
