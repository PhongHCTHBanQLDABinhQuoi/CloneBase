# DANH SÁCH TỔNG — mọi việc còn lại để hoàn thành hệ thống

*Lập ngày 25/12/2026. Một bản duy nhất, gộp mọi nguồn: 28 bảng đối chiếu, `CON-THIEU.md`,
`THIEU-API.md`, `CON-ROI-XUONG-NODE.md`, và các mục rà soát bảo mật / vận hành.*

---

## 0. Đang ở đâu

| | |
|---|---|
| Phân hệ | 29 |
| Tuyến API cấp phân hệ cổng Rust phục vụ trực tiếp | ~1.430 / ~1.445 (≈ 99%) |
| Kiểm thử Rust | 23 + 286 đạt, 0 hỏng |
| Kiểm thử hợp đồng | **4289 đạt / 0 hỏng** (trước đây 14 lỗi "có sẵn", đã dọn về 0) |
| Kiểm thử đầu-cuối xuyên phân hệ | 42/42 đạt (7 mạch nghiệp vụ) |
| Bộ đối chiếu Node↔Rust | đủ 29 phân hệ (11 bộ mới bổ sung) |
| Giao diện `/ui` phủ chức năng | ~80% trên ~1.400 chức năng |

Gói 01–20 đã chạy xong. Những gì dưới đây là **phần còn lại thật sự**.

---

## A. CHẶN TRIỂN KHAI — bốn việc này không giao ai được, HCTH phải quyết

| # | Việc | Vì sao không giao được |
|---|---|---|
| A1 | **Gộp 13 nhánh** đang chờ (xem Phần B) | Người gộp phải có quyền đẩy `main`; và phải chạy lại bộ kiểm thử sau mỗi lần gộp. |
| A2 | **Chép `data/phan-cong.json`** vào thư mục dữ liệu hệ thống thật | Đổi cấu hình hệ thống đang chạy. Thiếu tệp này, hai nút *"Nạp mẫu quy trình theo Base"* và *"Nạp mẫu loại đề xuất theo Base"* sẽ giao bước cho **phòng** thay vì đúng người. CSDL hiện có không bị ảnh hưởng. |
| A3 | **`migrations/0007_assets.sql`** còn 1 dòng ghi họ tên thật | Không sửa được: `migrate.rs` đối chiếu checksum migration đã áp — đổi một chữ là máy chủ **không khởi động nổi** trên mọi CSDL đã chạy. Hai đường: xử lý checksum cho bản đã cài, hoặc viết lại lịch sử Git. |
| A4 | **Lịch sử Git** vẫn còn đủ danh tính ở các commit cũ | Kho đang **công khai**. Viết lại lịch sử là thao tác không đảo ngược và buộc mọi bản sao phải lấy lại. |

---

## B. 13 nhánh chờ gộp

Gộp theo thứ tự này (ít đụng nhau trước, nhiều nhất sau). **Sau mỗi lần gộp** chạy:
`platform-rust\build.ps1 test -p platform-core -p platform-web` và `node tests/contract/run.mjs -j 2`.

| Thứ tự | Nhánh | Gói | Quy mô | Ghi chú khi gộp |
|---|---|---|---|---|
| 1 | `fix/may-chu-dot2` | 09 máy chủ | 10 commit, 28 tệp | Máy chủ — gộp trước để các nhánh giao diện có API. |
| 2 | `fe/in-an` | 01 lớp in A4 | 31 tệp | Thêm `components/print/**`, ít đụng ai. |
| 3 | `fe/dia-chi` | 02 trạng thái trên URL | 17 tệp | Đụng `router/index.js`. |
| 4 | `fe/vanthu-bang` | 03 Văn thư + Bảng | 12 tệp | |
| 5 | `fe/taisan` | 05 Tài sản | 6 commit, 70 tệp | Đã tự nối lên 01 và 02. |
| 6 | `fe/quantri` | 06 Quản trị + khung | 3 commit, 40 tệp | Đụng `AppShell.vue` — gộp trước các nhánh chạm khung. |
| 7 | `fe/bang-dieu-hanh` | 07 Bảng điều hành | 8 commit | **Chưa đẩy lên origin** — phải `git push -u origin fe/bang-dieu-hanh` trước. |
| 8 | `fe/congviec-quytrinh` | 08 Công việc + Quy trình | 1 commit | **Chưa đẩy lên origin.** |
| 9 | `fe/pii` | 04 năm phân hệ dữ liệu cá nhân | 84 tệp | Lớn nhất. Gộp xong **phải rà lại quyền**: đây là nhóm chạm dữ liệu công dân, nhân sự, lương. |
| 10 | `fe/con-sot` | 10 nốt 29 việc nhỏ | 12 tệp | |
| 11 | `fe/base-lark` | 17 chức năng Base/Lark | 4 tệp | |
| 12 | `fe/dien-thoai` | 15 điện thoại | 4 tệp | Chủ yếu CSS — gộp gần cuối. |
| 13 | `fe/tiep-can` | 16 tiếp cận | 10 tệp | Chủ yếu CSS — gộp cuối. |

---

## C. Giao diện còn lại — khoảng 128 việc

**Cảnh báo về con số này.** Nó lấy từ cột `/ui` của 28 bảng đối chiếu, chọn bản mới nhất có được
cho từng phân hệ. Nhiều nhánh **làm xong việc nhưng không cập nhật lại bảng**, nên con số dưới đây
**có thể cao hơn thực tế**. Việc đầu tiên sau khi gộp xong 13 nhánh là **chấm điểm lại toàn bộ 28 bảng
trên `main` đã gộp** — làm xong mới biết con số thật.

| Phân hệ | Thiếu | Một phần | Ghi chú |
|---|---|---|---|
| `dashboard` | 16 | 5 | Nhánh 07 chưa cập nhật bảng — **gần như chắc chắn đã làm bớt**. |
| `tasks` | 14 | 0 | Nhánh 08 chưa cập nhật bảng — **cần chấm lại trước khi giao**. |
| `portal` | 12 | 0 | |
| `docs` | 10 | 0 | |
| `workflow` | 10 | 0 | Nhánh 08 chưa cập nhật bảng. |
| `admin` | 2 | 5 | |
| `kpi` | 7 | 0 | |
| `meetings` | 6 | 0 | |
| `news` | 6 | 0 | |
| `timeoff` | 6 | 0 | |
| `training` | 6 | 0 | |
| `recruit` | 4 | 0 | |
| `attendance` · `onboarding` · `tables` | 3 mỗi phân hệ | 0 | |
| `booking` · `chat` · `delegation` · `drive` | 2 mỗi phân hệ | 0/1 | |
| `assets` · `esign` | 1 mỗi phân hệ | 0 | |

---

## D. Máy chủ còn thiếu

### D1. 47 mục trong `THIEU-API.md`
Giao diện cần cờ hoặc tuyến mà máy chủ chưa trả. Hai mục nặng nhất, đã xác minh:

- `GET /api/files` và `GET /api/comments` **không trả `can_delete`** theo từng tệp / từng bình luận.
  Hệ quả: nút xóa tự tính ở trình duyệt — hiện cho người không có quyền (bấm vào thì 403), và
  **bị giấu với người có quyền**. Phải trả cờ từ máy chủ, kèm cờ khóa khi tệp đang trình ký.
- Bước *"Cấp số, ngày ban hành"* không giao được khi trình ký — máy chủ chặn (`esign.rs:990`).

### D2. ~31 tuyến đường nóng còn ở Node — **cần HCTH quyết**
Đường nóng **cấp phân hệ** đã native ~100%. Phần còn lại là **lõi nền tảng dùng chung**, luôn bật,
không có cờ `PORTED_MODULES`:

`/api/me/*` · `/api/notifications/*` · `/api/files` · `/api/comments` · `/api/search` ·
`/api/directory/*` · `/api/home/summary` · `/api/avatars`

Đây là hệ con xuyên suốt mọi phân hệ, nên chuyển sang Rust là một đợt riêng, rủi ro cao hơn
chuyển một phân hệ. 15 tuyến còn rơi Node ở lớp phân hệ đều **cố ý giữ** (SSE, SMTP, hàng đợi thư,
worker webhook, bộ nhớ đệm cấu hình, khôi phục sao lưu) — không chuyển.

---

## E. Mảng chưa ai chạm

| Việc | Trạng thái đã xác minh | Vì sao cần |
|---|---|---|
| **Quên mật khẩu** | **KHÔNG CÓ.** Toàn hệ thống chỉ có `POST /api/auth/change-password` (tự đổi khi đã đăng nhập) và `POST /api/admin/users/{id}/reset-password` (quản trị đặt lại). Không có màn hình "Quên mật khẩu" nào trong `web/src`. | Người dùng quên mật khẩu **phải gọi quản trị**. Nếu chính tài khoản quản trị bị khóa thì **không ai vào được**. |
| **Tải nặng thật** | Đã phân trang các danh sách lớn (gói 14), nhưng **chưa ai đo** hệ thống với dữ liệu một năm vận hành. | Phân trang đúng không bảo đảm truy vấn đủ nhanh. Cần đo trước khi bàn giao. |
| **Tài liệu vận hành & bàn giao** | `docs/04-HUONG-DAN-CAI-DAT-VAN-HANH.md` có, nhưng chưa rà lại sau toàn bộ đợt này. | Người tiếp quản cần biết cách cài, sao lưu, phục hồi, xử lý sự cố. |
| **Hướng dẫn người dùng cuối** | Chưa có. | 29 phân hệ, cán bộ không tự mò ra được. |

Đã có sẵn, **không cần làm lại** (đã kiểm): sao lưu & phục hồi, nhật ký kiểm toán, xác thực hai lớp,
xuất Excel, thông báo trong hệ thống, lớp in A4 theo Nghị định 30/2020.

---

## F. Thứ tự đề nghị

1. **A1** gộp 13 nhánh → chạy lại toàn bộ kiểm thử.
2. **Chấm điểm lại 28 bảng** trên `main` đã gộp → mới biết con số thật ở Phần C.
3. **E1 quên mật khẩu** — đây là thứ khóa người dùng ra ngoài hệ thống, không phải thiếu tính năng.
4. **D1** 47 mục máy chủ (ưu tiên `can_delete` của tệp và bình luận — đang sai quyền ở cả hai chiều).
5. **A2** chép tệp phân công khi triển khai.
6. Phần C còn lại, chia gói theo phân hệ như các gói 01–20.
7. **E2** đo tải, **E3/E4** tài liệu.
8. **D2** và **A3/A4** — để sau cùng, cần HCTH quyết trước.
