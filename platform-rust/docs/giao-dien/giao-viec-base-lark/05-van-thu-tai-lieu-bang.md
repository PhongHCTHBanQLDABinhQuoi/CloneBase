# GÓI 5 — Văn thư, Kho tài liệu, Bảng dữ liệu, Bảng tin

**35 mục** (`tables` 10 · `drive` 9 · `docs` 8 · `news` 8) — trong đó **7 mức Cao**, nhiều nhất trong tám gói.
Đọc `00-LUAT-CHUNG.md` trước. Nhánh: `blk/van-thu-bang`.

    git -C "D:\code banqlda\CloneBase" worktree add -b blk/van-thu-bang "D:\code banqlda\CloneBase-blk5" main

## Mức Cao — ba cột của Bảng dữ liệu là phần nặng nhất
1. **Cột Tra cứu (Lookup) thành cột thật** — kéo giá trị một cột của bảng đích sang, không phải chỉ
   lưu khóa ngoại. Đây là thứ biến Bảng dữ liệu từ "bảng tính" thành "cơ sở dữ liệu dùng được".
2. **Cột Tổng hợp (Rollup)** — đếm / tổng / trung bình / nhỏ nhất / lớn nhất theo các bản ghi liên kết.
3. **Thanh tổng hợp cuối bảng** — Đếm, Tổng, Trung bình cho cột số và cột tiền, lưu theo từng chế độ xem.
4. **Nhắc không thu thập căn cước / số tài khoản / thông tin người dân** ngay khi tạo bảng và tạo cột.
   Mục này **không phải trang trí**: Bảng dữ liệu cho người dùng tự tạo cột, nên đây là đường rò dữ
   liệu cá nhân dễ nhất trong cả hệ thống. Làm cho tử tế: cảnh báo đúng lúc đang gõ tên cột.
5. **Xem trước PDF ngay trong ngăn chi tiết** của Kho tài liệu — *kiểm trước, gói 10 có thể đã làm.*
6. **Huy hiệu "Khóa trình ký"** trên dòng tệp và trong ngăn chi tiết — cần máy chủ trả cờ khóa.
7. Mục Cao còn lại — xem §4 của `drive.md`.

## Việc máy chủ đã biết là thiếu, liên quan trực tiếp gói này
`GET /api/files` và `GET /api/comments` **không trả `can_delete`** theo từng tệp / từng bình luận, nên
`AttachmentsPanel.vue` và `CommentsPanel.vue` đang **tự suy quyền xóa ở trình duyệt**. Hệ quả hai chiều:
nút xóa hiện cho người không có quyền, và **bị giấu với người có quyền**. Gói này nên sửa luôn: trả cờ
từ máy chủ, kèm cờ khóa khi tệp đang trình ký. Đây là mục 1 trong `THIEU-API.md`.

## Lưu ý
- Nhóm Hỏi–đáp và Sáng kiến của `news` còn thiếu nhiều (gắn sao, theo dõi, chủ đề + chuyên gia + điểm
  thưởng, tiến trình xét sáng kiến).
- `docs` phải giữ đúng khuôn Nghị định 30/2020 — lớp in A4 đã có sẵn ở `components/print/**`, dùng lại,
  đừng tự dựng lớp in mới.
