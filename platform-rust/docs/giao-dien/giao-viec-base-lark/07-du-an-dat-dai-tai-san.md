# GÓI 7 — Dự án đầu tư, Bồi thường giải phóng mặt bằng, Tài sản

**25 mục** (`ipm` 9 · `gpmb` 8 · `assets` 8) — trong đó **3 mức Cao**.
Đọc `00-LUAT-CHUNG.md` trước. Nhánh: `blk/du-an-dat-dai`.

    git -C "D:\code banqlda\CloneBase" worktree add -b blk/du-an-dat-dai "D:\code banqlda\CloneBase-blk7" main

## CẢNH BÁO: `gpmb` chứa thông tin người dân
Hồ sơ bồi thường gắn với hộ dân có thật: họ tên, địa chỉ, diện tích, số tiền. Tuyệt đối không đưa dữ
liệu thật vào mã, ca kiểm thử, ảnh chụp màn hình hay báo cáo. Dữ liệu thử phải do chính bộ kiểm thử tạo.

## Mức Cao
1. **Cảnh báo hạn niêm yết dự thảo và hạn thông báo thu hồi đất** — đây là **hạn luật định**, trễ là
   hỏng hồ sơ pháp lý. Cần máy chủ tính và nhắc, không phải để người dùng tự nhớ.
2. **Lịch nhắc tự động hằng ngày** cho `ipm` (bảo lãnh, mốc tiến độ) chạy ở máy chủ Rust.
3. **Nhập tài sản từ Excel (.xlsx)** thay vì chỉ CSV. Cột "cần gì" ghi *còn phụ thuộc Node* — kiểm xem
   phần đọc .xlsx hiện nằm ở đâu trước khi bắt tay.

## Một chuyện phải biết trước về `ipm`
Bản Rust hiện **chặt hơn** bản Node: admin `*` **không** quản lý được dự án đầu tư (`ipm.rs:289`).
Đây là **cố ý**, đúng lệnh thường trực "admin không vượt quyền thực thể đã đăng ký". Nếu cổng đối chiếu
báo lệch ở chỗ này thì **ghi nhận là ngoại lệ có chủ ý**, **tuyệt đối không nới Rust cho khớp Node**.

## Lưu ý
Tem QR tài sản: cửa sổ in chỉ được nhúng ảnh **cùng nguồn** hoặc `data:image/`; ảnh từ địa chỉ ngoài là
mỗi lần in một lần gọi ra ngoài kèm dấu vết.
