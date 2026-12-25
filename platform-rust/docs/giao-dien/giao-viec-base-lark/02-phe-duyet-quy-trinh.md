# GÓI 2 — Phê duyệt và quy trình: Đề xuất, Quy trình, Ký số, Ủy quyền

**32 mục** (`requests` 9 · `workflow` 10 · `esign` 7 · `delegation` 6) — trong đó **6 mức Cao**.
Đọc `00-LUAT-CHUNG.md` trước. Nhánh: `blk/phe-duyet`.

    git -C "D:\code banqlda\CloneBase" worktree add -b blk/phe-duyet "D:\code banqlda\CloneBase-blk2" main

## Vì sao
Đây là **mạch sống của cơ quan**: đề xuất → duyệt → ký → ban hành. Lãnh đạo duyệt trên điện thoại,
nên mọi thứ ở gói này phải dùng được ở bề rộng 375px, không phải "xem được".

## Mức Cao
1. **Duyệt nhanh ngay trong thông báo** (Duyệt · Từ chối · Xem) kèm tóm tắt 3–5 trường chính — *kiểm
   trước: gói 17 có thể đã làm (`NotificationQuickAction.vue`); nếu có rồi thì rà lại chất lượng và
   mở rộng cho các loại phiếu còn thiếu, đừng làm lại.*
2. **Chuyển bước nhanh trong thông báo** (Chuyển bước · Trả về) cho phiếu quy trình.
3. **Nhắc duyệt thủ công** từ người lập / người theo dõi, **có giới hạn tần suất** — không có giới hạn
   là thành công cụ quấy rối lãnh đạo.
4. **Kéo thả Kanban theo bước** — *kiểm trước: gói 08 đã làm `WfBoardTab.vue`; nếu đã có thì bổ sung
   phần kéo thả nếu còn thiếu.*
5. **In phiếu khổ A4 không cần mẫu Word** (đã có API, chỉ thiếu giao diện).
6. **Nhật ký ủy quyền** — người nhận ủy quyền **đã xử lý thay những việc gì** trong thời gian ủy
   quyền, xem ngay tại trang chi tiết. Cần máy chủ ghi lại.

## Ranh giới bảo mật của gói này — đọc kỹ
- Duyệt là thao tác **không đảo ngược**. Mọi nút duyệt nhanh phải có bước xác nhận và hiện rõ đang
  duyệt cái gì, của ai, số tiền bao nhiêu nếu có.
- **Quyền duyệt do máy chủ quyết**, tuyệt đối không suy ở trình duyệt từ "người tạo khác tôi".
- Tệp **đang trình ký bị khóa xóa kể cả admin** — không được nới trong bất kỳ mục nào.
- Nhật ký ủy quyền là **dấu vết kiểm toán**: chỉ ghi thêm, không cho sửa, không cho xóa.

## Việc máy chủ đã biết là thiếu
Bước *"Cấp số, ngày ban hành"* không giao được khi trình ký — máy chủ chặn ở `esign.rs:990`.
`POST /api/esign/{id}/number` vẫn **cố ý ở Node** (quyết định WAVE 8.5 GAP-E3). Đụng tới chỗ này thì
đọc ghi chú tại `esign.rs:1468` trước, và **không tự ý chuyển sang Rust**.
