# NHIỆM VỤ 17 — Chức năng Base / Lark có mà ta chưa có

Kho `D:\code banqlda\CloneBase`.

    git -C "D:\code banqlda\CloneBase" worktree add -b fe/base-lark "D:\code banqlda\CloneBase-bl" main

## Vì sao
Các bảng đối chiếu đã đo "ta so với bản cũ của chính mình". Nhưng mục **§4 của từng bảng** còn ghi những thứ
**Base và Lark có mà cả bản cũ lẫn bản mới đều chưa có** — đây mới là khoảng cách thật so với sản phẩm thương mại.

## Việc
1. Đọc **mục 4 "Base / Lark có mà hệ thống CHƯA có"** trong cả 27 tệp `platform-rust/docs/giao-dien/*.md`.
   Gom lại thành một bảng xếp theo mức cần (Cao / Vừa / Thấp) và theo công sức. Ghi ra
   `platform-rust/docs/giao-dien/BASE-LARK-CON-THIEU.md`.
2. Làm những mục **mức Cao mà máy chủ ĐÃ CÓ tuyến** — tức chỉ thiếu màn hình. Đã biết một mục đáng giá:
   **duyệt nhanh ngay trong thông báo** (Duyệt · Từ chối · Xem, kèm tóm tắt 3–5 trường chính), kiểu Lark Approval
   — lãnh đạo hay duyệt trên điện thoại, mà hiện phải mở hẳn màn chi tiết mới duyệt được.
3. Mục nào cần máy chủ làm thêm thì **đừng bịa**: ghi vào `docs/giao-dien/THIEU-API.md` và nêu trong báo cáo.
4. Tham khảo đặc tả kiểu Lark trong `platform-rust/docs/lark/`. **Cảnh báo:** hai tệp `docs/lark/workflow.md`
   và `docs/lark/booking.md` liệt kê đường dẫn API **không khớp mã thật** — luôn lấy đường dẫn từ mã, không từ tệp đó.

## Luật
- **Không sao chép mã, giao diện hay thương hiệu của Base/Lark.** Chỉ lấy ý tưởng chức năng rồi tự làm theo
  ngôn ngữ thiết kế của hệ thống này (`platform-rust/DESIGN.md`). Không chép chuỗi chữ, không chép biểu tượng,
  không dùng tên thương hiệu của họ trong giao diện.
- CHỈ sửa `platform-rust/web/**` và hai tệp `.md` nêu trên. KHÔNG chạm `crates/**`, `server/**`, `.env`, `data/`.
- Duyệt nhanh là thao tác **không đảo ngược**: phải có bước xác nhận, phải hiện rõ đang duyệt cái gì,
  và quyền duyệt do máy chủ quyết — không tự suy ở trình duyệt.
- Không thêm phụ thuộc. Không bịa dữ liệu.
- Thử trên bản mẫu `http://127.0.0.1:8180`. **KHÔNG gọi 8080/8081.**

`npm run build` sạch. `git push -u origin fe/base-lark`. KHÔNG merge `main`.
Báo cáo: bảng tổng hợp §4 (bao nhiêu mục, chia theo mức), mục nào đã làm, mục nào chờ máy chủ.
