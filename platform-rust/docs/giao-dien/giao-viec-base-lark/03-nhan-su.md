# GÓI 3 — Nhân sự: Hồ sơ, Nhận việc, Tuyển dụng, Đào tạo

**35 mục** (`hrm` 9 · `onboarding` 10 · `recruit` 9 · `training` 7) — trong đó **4 mức Cao**.
Đọc `00-LUAT-CHUNG.md` trước. Nhánh: `blk/nhan-su`.

    git -C "D:\code banqlda\CloneBase" worktree add -b blk/nhan-su "D:\code banqlda\CloneBase-blk3" main

## CẢNH BÁO: đây là gói chạm dữ liệu cá nhân
Bốn phân hệ này chứa hồ sơ cán bộ, người phụ thuộc, hồ sơ ứng viên. **Mỗi màn hình phải tự hỏi: người
đang xem có quyền thấy trường này không?** Phân hệ `hrm` đã có sẵn 4 ca kiểm thử canh đúng chuyện này
(`hrm/h3.rs`): tóm tắt không lộ tên thân nhân, che giá trị gia đình theo người xem, danh sách rút gọn
của người khác, đề xuất người phụ thuộc bị che khi không đủ quyền. **Làm thêm chức năng thì phải làm
thêm ca kiểu đó**, không được để chức năng mới chọc thủng lớp che sẵn có.

## Mức Cao
1. **Bàn giao nhân sự** khi thôi việc / điều động — danh sách việc, tệp, quyền cần chuyển giao.
   Đây là mục quan trọng nhất gói này: hiện người nghỉ việc vẫn **giữ nguyên quyền** cho tới khi ai đó
   nhớ ra mà gỡ. Phải ra được: ai nhận việc gì, tệp nào chuyển cho ai, quyền nào thu hồi, và **thu hồi
   thật** chứ không chỉ liệt kê.
2. **Lịch chạy nhắc hết thử việc hằng ngày (07:30)** — cần máy chủ, chạy nền.
3. **Kết xuất PDF chứng nhận đào tạo** từ máy chủ (tệp lưu được, gửi kèm thư) thay vì chỉ in ra màn hình.
4. Mục Cao còn lại của `hrm` — xem §4 của `hrm.md`.

## Lưu ý
- Trang học bài của `training` hiện **không nhúng PDF/video**, chỉ có liên kết tải — hỏng hẳn nghiệp vụ
  "đọc tài liệu rồi xác nhận đã đọc". Dùng thẻ `<video>`/`<iframe>` sẵn có và `/vendor/pdfjs` do hệ
  thống tự phục vụ; **không tải thư viện từ mạng ngoài**, chính sách bảo mật nội dung đã khóa `'self'`.
- Nút "Điền biểu mẫu" của `onboarding` hỏng là **lỗi máy chủ**, không vá ở giao diện.
