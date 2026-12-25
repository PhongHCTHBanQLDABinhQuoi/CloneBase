# NHIỆM VỤ 15 — Dùng được trên điện thoại

Kho `D:\code banqlda\CloneBase`. Giao diện Vue 3 ở `platform-rust/web`.

    git -C "D:\code banqlda\CloneBase" worktree add -b fe/dien-thoai "D:\code banqlda\CloneBase-dt" main

## Vì sao
Lãnh đạo duyệt đề xuất, duyệt nghỉ phép, xem lịch họp **trên điện thoại**. Giao diện mới dựng cho màn hình
rộng; chưa ai kiểm nó trên màn hẹp. Nếu nút Duyệt rơi ra ngoài màn hình thì cả mạch phê duyệt đứng lại.

## Việc
1. Rà toàn bộ `/ui` ở bề rộng **375px** (điện thoại) và **768px** (máy tính bảng). Với mỗi phân hệ ghi lại:
   có cuộn ngang không, có chữ bị cắt không, nút có bấm được không (tối thiểu 44×44px), bảng rộng xử lý ra sao.
2. Sửa theo thứ tự ưu tiên **mạch phê duyệt trước**: Trang chủ → Đề xuất (danh sách + chi tiết + nút Duyệt/Từ chối)
   → Nghỉ phép → Công việc → Cuộc họp → Thông báo → Văn thư. Còn thời gian thì làm tiếp các phân hệ khác.
3. Thanh bên trên màn hẹp phải thu lại thành nút mở/đóng, không chiếm chỗ.
4. Bảng nhiều cột: cho cuộn ngang trong khung riêng (đừng để cả trang cuộn ngang), hoặc đổi sang dạng thẻ.
5. Hộp thoại và ngăn kéo: trên màn hẹp phải chiếm trọn màn hình, không bị tràn.

## Cách kiểm
Bản mẫu `http://127.0.0.1:8180`, tài khoản `data-demo/TAI-KHOAN-MAU.txt`. **KHÔNG gọi 8080/8081.**
Dùng chế độ giả lập điện thoại của trình duyệt, đặt đúng 375×812 rồi **tải lại trang** để các kiểm tra lúc nạp chạy lại.
Chụp màn hình trước/sau cho ít nhất 7 phân hệ ưu tiên, lưu vào thư mục tạm (ĐỪNG commit ảnh có dữ liệu).

## Luật
- CHỈ sửa `platform-rust/web/**`, và **chỉ CSS/bố cục** — đừng đổi logic, đừng đổi tên trường gửi lên máy chủ.
- **Đừng ẩn chức năng đi cho gọn.** Màn hẹp phải làm được đúng những việc màn rộng làm được; xếp lại chỗ, không cắt bớt.
- Không thêm phụ thuộc. Không đặt `user-scalable=no` — người dùng phải phóng to được.
- Nhiều gói khác đang sửa cùng các tệp `.vue`. Vì vậy: **ưu tiên sửa trong khối `<style>` của từng tệp và các tệp
  CSS dùng chung**, hạn chế đụng `<template>`; chỗ nào buộc phải đổi `<template>` thì ghi rõ trong báo cáo
  để người gộp biết mà để ý.
- `npm run build` sạch. `git push -u origin fe/dien-thoai`. KHÔNG merge `main`.
