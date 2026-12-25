# NHIỆM VỤ 21 — Gộp hết 13 nhánh vào `main` và chốt trạng thái

Kho `D:\code banqlda\CloneBase`, nhánh đích `main`. Làm **trực tiếp trên kho chính**, không tạo worktree.
Đọc `platform-rust/docs/giao-dien/DANH-SACH-TONG-HOAN-THANH.md` trước để nắm toàn cảnh.

## Bước 0 — đẩy hai nhánh còn kẹt ở máy
`fe/bang-dieu-hanh` (8 commit) và `fe/congviec-quytrinh` (1 commit) **chưa có trên origin**.
Đẩy trước, không thì gộp xong người khác lấy về không thấy:
```
git push -u origin fe/bang-dieu-hanh
git push -u origin fe/congviec-quytrinh
```

## Bước 1 — ghi lại mốc TRƯỚC khi gộp
Chạy và **ghi con số ra giấy**, đây là mốc để biết có làm hỏng gì không:
```
cd platform-rust
powershell -NoProfile -ExecutionPolicy Bypass -File .\build.ps1 test -p platform-core -p platform-web
cd ..
node tests/contract/run.mjs -j 2
```
Mốc hiện tại: **Rust 23 + 286 đạt, 0 hỏng** · **hợp đồng 4289 đạt, 0 hỏng**.

## Bước 2 — gộp 13 nhánh, ĐÚNG THỨ TỰ NÀY
Thứ tự đã xếp theo mức đụng nhau: máy chủ trước, lớp dùng chung giữa, CSS cuối.

| # | Nhánh | Lưu ý |
|---|---|---|
| 1 | `fix/may-chu-dot2` | Máy chủ — gộp đầu để các nhánh giao diện có API. |
| 2 | `fe/in-an` | Thêm `web/src/components/print/**`. |
| 3 | `fe/dia-chi` | Đụng `web/src/router/index.js`. |
| 4 | `fe/vanthu-bang` | |
| 5 | `fe/taisan` | 6 commit — đã tự nối lên nhánh 1 và 2 rồi. |
| 6 | `fe/quantri` | Đụng `AppShell.vue` — phải gộp trước mọi nhánh chạm khung. |
| 7 | `fe/bang-dieu-hanh` | 8 commit. |
| 8 | `fe/congviec-quytrinh` | |
| 9 | `fe/pii` | 84 tệp, lớn nhất. |
| 10 | `fe/con-sot` | |
| 11 | `fe/base-lark` | |
| 12 | `fe/dien-thoai` | Chủ yếu CSS. |
| 13 | `fe/tiep-can` | Chủ yếu CSS. |

Mỗi nhánh làm đủ ba việc, **xong hẳn một nhánh mới sang nhánh sau**:
1. Thử khô trước: `git merge-tree $(git merge-base main origin/<nhánh>) main origin/<nhánh>`
   — có xung đột thì xử ngay, đừng gộp chồng lên.
2. `git merge --no-ff origin/<nhánh>` (kết thúc thông điệp bằng dòng `Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>`).
3. Kiểm: `npm run build` trong `platform-rust/web` phải sạch; nếu nhánh đụng `crates/**` thì chạy lại
   bộ kiểm thử Rust; cứ 3 nhánh chạy lại bộ hợp đồng một lần.

**Khi có xung đột:** đọc cả hai phía rồi mới quyết, đừng chọn bừa một bên. Nếu là xung đột *ngữ nghĩa*
(hai nhánh cùng đổi một trường theo hai hướng) thì giữ phía **siết quyền chặt hơn**, không giữ phía nới.

## Bước 3 — sau khi gộp hết, chấm điểm lại 28 bảng
Con số "128 việc giao diện còn lại" hiện **không đáng tin**: nhiều nhánh làm xong việc nhưng không cập
nhật lại bảng (`dashboard` vẫn ghi 21 việc dù nhánh 07 có 8 commit; `tasks` vẫn ghi 14 dù nhánh 08 đã làm).
Việc của bạn: mở từng tệp `platform-rust/docs/giao-dien/<phân hệ>.md`, **đối chiếu với mã đã gộp**,
chấm lại cột `/ui` (`Đủ` / `Một phần` / `Thiếu`), rồi sinh lại `CON-THIEU.md`.
Đây là đầu vào để giao đợt việc tiếp theo — chấm sai là giao trùng.

## Bước 4 — chốt
```
git push origin main
```
Rồi chạy lần cuối: Rust, hợp đồng, `node tests/contract/run.mjs -j 2`, và bộ đầu-cuối
(`tests/` — xem `docs/e2e` nếu có), đối chiếu với mốc ở Bước 1.

## TUYỆT ĐỐI KHÔNG LÀM
- **KHÔNG gọi cổng 8080/8081** — đó là hệ thống thật đang chạy trên CSDL thật.
- **KHÔNG chạm `data/`, `.env`, `data-demo/`.** Riêng việc chép `data/phan-cong.json` vào thư mục dữ liệu
  hệ thống thật là **việc của HCTH**, đã ghi trong danh sách tổng — đừng tự làm.
- **KHÔNG sửa `platform-rust/crates/platform-core/migrations/0007_assets.sql`.** Đổi một chữ là
  `migrate.rs` báo lệch checksum → máy chủ **không khởi động nổi** trên mọi CSDL đã áp migration này,
  kể cả hệ thống thật.
- **KHÔNG viết lại lịch sử Git, KHÔNG `push --force`.**
- **KHÔNG nới quyền để làm hết xung đột.** Kiểm quyền 2 lớp ở máy chủ; admin `*` không vượt quyền thực
  thể đã đăng ký; tệp đang trình ký khóa xóa kể cả admin.
- **KHÔNG sửa ca kiểm thử cho nó xanh.** Hỏng thì tìm nguyên nhân thật.
- **KHÔNG đưa danh tính thật vào commit, tài liệu hay báo cáo** — kho này đang công khai.

## Báo cáo khi xong
Mỗi nhánh: gộp sạch hay có xung đột, xung đột nào xử ra sao. Con số kiểm thử trước và sau.
Bảng phân hệ sau khi chấm lại (còn bao nhiêu Thiếu / Một phần). Và **việc nào bạn cố tình không làm, vì sao**.
