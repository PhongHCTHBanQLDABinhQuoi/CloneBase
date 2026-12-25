# NHIỆM VỤ 12 — Gỡ danh tính cán bộ khỏi tài liệu công khai

Kho `D:\code banqlda\CloneBase` — **kho CÔNG KHAI trên GitHub**, chủ dự án đã quyết giữ công khai.

    git -C "D:\code banqlda\CloneBase" worktree add -b docs/go-ten-tai-lieu "D:\code banqlda\CloneBase-doc" main

## Vì sao
Mã nguồn đã gỡ sạch danh tính ở đợt trước. **Tài liệu thì chưa** — và đây mới là chỗ lộ nhiều nhất còn lại:
gộp lại là cả sơ đồ tổ chức, họ tên lãnh đạo, ai phụ trách việc gì.

| Tệp | Số dòng có họ tên | Số dòng có tên đăng nhập |
|---|---|---|
| `docs/06-KHAO-SAT-THUC-TE-BASE.md` | 13 | 1 |
| `platform-rust/docs/TRI-THUC-TONG-HOP.md` | 6 | 9 |
| `docs/05-VAN-DE-CAN-QUYET-DINH.md` | 5 | 1 |
| `docs/04-HUONG-DAN-CAI-DAT-VAN-HANH.md` | 1 | 1 |

## Lấy danh sách cần tìm ở ĐÂU — đọc kỹ
**Tệp hướng dẫn này cố ý KHÔNG liệt kê tên thật nào**, vì bản thân nó cũng nằm trong kho công khai.
Lấy danh sách từ nguồn ngoài Git:
- `data/phan-cong.json` ở kho chính (nằm trong `.gitignore`) — có đủ tên đăng nhập theo vai trò và theo phòng.
- Nếu máy không có tệp đó: lấy từ lịch sử Git, ví dụ `git show <commit trước đợt gỡ tên>:server/modules/admin/seed.js`.
- Hoặc truy vấn CSDL đang chạy (chỉ đọc).

Dựng danh sách đó thành **biến trong phiên làm việc của bạn**, dùng để `git grep`. **TUYỆT ĐỐI không ghi
danh sách tên thật vào bất kỳ tệp nào sẽ commit**, kể cả trong câu lệnh mẫu, chú thích hay báo cáo.

## Việc — thay, KHÔNG xóa
Đây là tri thức và lịch sử dự án; cắt phăng sẽ mất giá trị tra cứu. Với mỗi chỗ:
- Họ tên → **chức danh hoặc vai trò**: "Giám đốc", "Phó Giám đốc phụ trách xây dựng",
  "đầu mối theo dõi tài sản", "cán bộ được phân công tiếp công dân". Giữ nguyên ý của câu.
- Tên đăng nhập → tên giả `nv01`, `nv02`… hoặc bỏ nếu câu vẫn đủ nghĩa.
- Chỗ nào là bảng phân công thật mà bỏ đi thì mất nội dung: chuyển sang mô tả theo chức danh, và ghi một dòng
  trỏ tới `data/phan-cong.json` cho người cần tra đích danh.

Rà cả kho chứ đừng chỉ 4 tệp trên. Rà thêm: số điện thoại di động, địa chỉ nhà, số căn cước, email cá nhân
(email cơ quan dùng chung thì giữ).

## MỘT CHỖ KHÔNG ĐƯỢC SỬA
`platform-rust/crates/platform-core/migrations/0007_assets.sql` còn 2 họ tên thật trong phần mô tả vai trò.
**ĐỪNG sửa tệp này.** `migrate.rs` đối chiếu checksum của migration đã áp: đổi một chữ là `VersionMismatch`
→ máy chủ không khởi động nổi trên mọi cơ sở dữ liệu đã chạy, kể cả hệ thống thật.
Thay vào đó, viết một mục trong báo cáo nêu hai đường xử để người quyết:
(a) sửa tệp rồi phải xử lý checksum cho mọi bản đã cài, hoặc (b) viết lại lịch sử Git.
Có thể **soạn sẵn** một migration mới chỉ sửa *dữ liệu mô tả vai trò trong CSDL* — nói rõ là nó gỡ khỏi màn hình
chứ không gỡ được chữ khỏi kho.

## Luật
- Chỉ sửa tệp `.md`. KHÔNG chạm mã, `.env`, `data/`, `data-demo/`. KHÔNG gọi cổng 8080/8081.
- **Không chép bất kỳ danh tính thật nào vào commit hay báo cáo** — kể cả để "ghi lại cái vừa xóa".
  Trong báo cáo chỉ nêu *số lượng* và *vị trí* (tệp:dòng), không nêu nội dung.
- Lịch sử Git vẫn còn các tên này ở commit cũ: nêu trong báo cáo, KHÔNG tự viết lại lịch sử, KHÔNG buộc đẩy.

`git push -u origin docs/go-ten-tai-lieu`. KHÔNG merge `main`.
Báo cáo: bảng tệp:dòng đã sửa (không kèm nội dung), và cách người khác tự dựng lại danh sách để kiểm.
