# NHIỆM VỤ 16 — Tiếp cận được bằng bàn phím và cho người kém thị lực

Kho `D:\code banqlda\CloneBase`. Giao diện Vue 3 ở `platform-rust/web`.

    git -C "D:\code banqlda\CloneBase" worktree add -b fe/tiep-can "D:\code banqlda\CloneBase-tc" main

## Vì sao
Đây là hệ thống của cơ quan nhà nước, cán bộ nào cũng phải dùng được. Cán bộ nhập liệu nhiều làm việc bằng
bàn phím nhanh hơn chuột nhiều lần. Mục này chưa ai rà.

## Việc
1. **Bàn phím**: đi hết các màn hình chính chỉ bằng Tab / Shift-Tab / Enter / Esc. Mọi thứ bấm được bằng chuột
   phải bấm được bằng bàn phím. Hộp thoại phải giữ tiêu điểm bên trong, Esc đóng được, đóng xong tiêu điểm
   quay lại chỗ cũ. **Không được bỏ viền tiêu điểm** — nếu đang bị bỏ thì trả lại.
2. **Nhãn**: mọi ô nhập có nhãn nhìn thấy được (không chỉ chữ mờ gợi ý). Nút chỉ có biểu tượng phải có nhãn đọc được.
   Biểu tượng trang trí phải ẩn khỏi trình đọc màn hình.
3. **Tương phản**: chữ thường tối thiểu 4.5:1 so với nền, ở **cả nền sáng lẫn nền tối**. Rà bảng màu dùng chung
   trước, sửa ở đó thay vì sửa từng chỗ. Đã biết một chỗ: nền `--surface-2` ở giao diện sáng là `#f8fafc`,
   gần như trắng, nên phần tô nền ngày nghỉ trong lịch gần như không thấy.
4. **Không dùng mỗi màu để truyền đạt**: trạng thái, mức khẩn, ngày lễ nửa buổi… phải có thêm chữ hoặc ký hiệu.
5. **Báo lỗi biểu mẫu**: lỗi hiện ngay cạnh ô sai, không chỉ gom một cục ở đầu trang; trình đọc màn hình phải đọc được.

## Luật
- CHỈ sửa `platform-rust/web/**`. Không đổi logic, không đổi tên trường gửi lên máy chủ.
- **Đừng để lộ thêm dữ liệu**: nhãn trợ năng không được chứa thông tin mà màn hình đang cố ý che
  (ví dụ số căn cước đã che thành `********1234` thì nhãn cũng chỉ được đọc phần đã che).
- Không thêm phụ thuộc. Nhiều gói khác đang sửa cùng tệp — hạn chế đụng `<template>`, ưu tiên CSS dùng chung;
  chỗ nào buộc phải đổi `<template>` thì ghi vào báo cáo.
- Thử trên bản mẫu `http://127.0.0.1:8180`. **KHÔNG gọi 8080/8081.**
- `npm run build` sạch. `git push -u origin fe/tiep-can`. KHÔNG merge `main`.

Báo cáo: bảng theo màn hình — lỗi tìm được, đã sửa gì, chỗ nào còn treo và vì sao.
