# NHIỆM VỤ 19 — Dọn các lỗi kiểm thử có sẵn về 0

Kho `D:\code banqlda\CloneBase`.

    git -C "D:\code banqlda\CloneBase" worktree add -b fix/loi-co-san "D:\code banqlda\CloneBase-lcs" main

## Vì sao
Bộ kiểm thử hợp đồng đang ở **4273 đạt / 14 hỏng**, và 14 lỗi đó bị coi là "có sẵn" suốt nhiều đợt nên ai
cũng bỏ qua. Vấn đề: khi mốc là "14 hỏng" thì **lỗi thứ 15 rất dễ lọt** mà không ai nhận ra. Dọn về 0 để
mốc trở lại là "0 hỏng" — lúc đó hỏng một ca là biết ngay.

## Việc
1. Chạy toàn bộ: `node tests/contract/run.mjs -j 2`. Liệt kê **từng ca hỏng**: phân hệ nào, hỏng ở đâu,
   kỳ vọng gì, nhận được gì. Nhật ký ở `%TEMP%\qtdh-contract-logs\<dấu thời gian>\`.
   Đã biết sơ bộ: `admin` 1 ("tên sao lưu lạ: 400"), `assets` 2 ("Biến động của tôi" và
   "Danh sách biến động theo quyền xem"), `timeoff-attendance` 11.
2. **Phân loại từng ca trước khi sửa** — đây là phần quan trọng nhất:
   - **(a) Lỗi thật của sản phẩm** → sửa mã, nói rõ sửa gì.
   - **(b) Ca kiểm thử viết sai, hoặc kỳ vọng đã lỗi thời** → sửa ca, và **giải thích vì sao kỳ vọng cũ sai**.
   - **(c) Hành vi cố ý khác bản Node** (ví dụ Rust siết quyền chặt hơn) → **ĐỪNG nới cho khớp.**
     Đánh dấu là ngoại lệ có chủ ý, ghi lý do ngay tại ca.
3. Hai lỗi mà chính bộ kiểm thử đã ghi nhận là **lỗi của bản Node**, đáng xử chứ không phải bỏ qua:
   - *"hr đổi được email tài khoản quản trị"* — đây là đường leo thang quyền: đổi email tài khoản quản trị
     rồi đặt lại mật khẩu qua email là chiếm được tài khoản đó. **Ưu tiên cao nhất trong nhiệm vụ này.**
   - *"khai báo hàng loạt nhận ngày không có thật"* — dữ liệu rác vào CSDL.
   Sửa ở **cả Node lẫn Rust** cho khớp, nếu không cổng đối chiếu sẽ báo lệch.
4. Xong thì cập nhật mốc trong tài liệu (`CLAUDE.md`, `docs/song-song/HANG-DOI.md` nếu có ghi) thành mốc mới.

## Luật
- **Không bao giờ sửa ca kiểm thử chỉ để nó xanh.** Mỗi ca xếp vào loại (b) phải có một câu giải thích.
- Không nới quyền. Mục 3 là **siết**.
- Rust và Node phải khớp: sửa hành vi ở đâu thì sửa cả hai bên, nếu không GATE báo "extra key".
- KHÔNG chạm `.env`, `data/`, `data-demo/`. KHÔNG gọi cổng 8080/8081.
- Mốc Rust phải giữ: **23 + 286 đạt, 0 hỏng**.

`git push -u origin fix/loi-co-san`. KHÔNG merge `main`.
Báo cáo: bảng 14 ca — phân loại (a)/(b)/(c) và cách xử; con số cuối cùng; mục 3 đã sửa ra sao.
