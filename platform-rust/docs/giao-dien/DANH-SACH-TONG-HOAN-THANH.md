# DANH SÁCH TỔNG — mọi việc còn lại để hoàn thành hệ thống

*Lập ngày 25/12/2026. Một bản duy nhất, gộp mọi nguồn: 28 bảng đối chiếu, `CON-THIEU.md`,
`THIEU-API.md`, `CON-ROI-XUONG-NODE.md`, và các mục rà soát bảo mật / vận hành.*

---

## 0. Đang ở đâu

| | |
|---|---|
| Phân hệ | 29 |
| Tuyến API cấp phân hệ cổng Rust phục vụ trực tiếp | ~1.430 / ~1.445 (≈ 99%) |
| Kiểm thử Rust | 23 + 290 đạt, 0 hỏng |
| Kiểm thử hợp đồng | **4289 đạt / 0 hỏng** (trước đây 14 lỗi "có sẵn", đã dọn về 0) |
| Kiểm thử đầu-cuối xuyên phân hệ | 42/42 đạt (7 mạch nghiệp vụ) |
| Bộ đối chiếu Node↔Rust | đủ 29 phân hệ (11 bộ mới bổ sung) |
| Giao diện `/ui` phủ chức năng | ≈ 84% trên 2.297 chức năng |

Gói 01–20 đã chạy xong. Những gì dưới đây là **phần còn lại thật sự**.

---

## A. CHẶN TRIỂN KHAI — bốn việc này không giao ai được, HCTH phải quyết

| # | Việc | Vì sao không giao được |
|---|---|---|
| A1 | ~~Gộp 13 nhánh~~ **đã xong** (xem Phần B) | — |
| A2 | **Chép `data/phan-cong.json`** vào thư mục dữ liệu hệ thống thật | Đổi cấu hình hệ thống đang chạy. Thiếu tệp này, hai nút *"Nạp mẫu quy trình theo Base"* và *"Nạp mẫu loại đề xuất theo Base"* sẽ giao bước cho **phòng** thay vì đúng người. CSDL hiện có không bị ảnh hưởng. |
| A3 | **`migrations/0007_assets.sql`** còn 1 dòng ghi họ tên thật | Không sửa được: `migrate.rs` đối chiếu checksum migration đã áp — đổi một chữ là máy chủ **không khởi động nổi** trên mọi CSDL đã chạy. Hai đường: xử lý checksum cho bản đã cài, hoặc viết lại lịch sử Git. |
| A4 | **Lịch sử Git** vẫn còn đủ danh tính ở các commit cũ | Kho đang **công khai**. Viết lại lịch sử là thao tác không đảo ngược và buộc mọi bản sao phải lấy lại. |

---

## B. 13 nhánh — ĐÃ GỘP vào `main` (25/12/2026, nhiệm vụ 21)

Đã gộp đủ 13 nhánh theo đúng thứ tự. Sau khi gộp: Rust 23 + 290 đạt, hợp đồng 4289 đạt / 0 hỏng.

**Chưa nằm trong nhánh nào** (còn là tệp chưa commit ở hai worktree, chưa gộp, chưa được chấm):

- `CloneBase-bdh` (`fe/bang-dieu-hanh`): 11 tệp giao diện Bảng điều hành.
- `CloneBase-cvqt` (`fe/congviec-quytrinh`): 7 tệp giao diện Quy trình.

Xử lý hai chỗ này **trước** khi giao việc `dashboard` và `workflow`, kẻo làm trùng.

---

## C. Giao diện còn lại — 610 việc (130 thiếu, 480 một phần)

Chấm lại trên `main` đã gộp, trên 2.297 chức năng (đủ 29 bảng): 1.687 Có → mức phủ ≈ 84% (Có = 1, Một phần = 0,5).
Con số "128 việc" trước đây thấp hơn thực tế vì nhiều bảng ghi số đếm lệch với chính bảng. Chấm bằng đọc mã,
**chưa chạy thử trên trình duyệt**. Chi tiết từng việc: `CON-THIEU.md` (sinh bằng `node platform-rust/scripts/sinh-con-thieu.mjs`).

Máy chủ đã sẵn, giao diện chưa dùng (giao được ngay): trường tùy biến của tài sản; gửi tệp PDF trong Tài liệu sang Ký điện tử.

| Phân hệ | Chức năng | Có | Một phần | Thiếu |
|---|---|---|---|---|
| `docs` | 101 | 40 | 51 | 10 |
| `news` | 100 | 48 | 34 | 18 |
| `kpi` | 85 | 38 | 36 | 11 |
| `admin` | 118 | 75 | 40 | 3 |
| `tasks` | 98 | 55 | 38 | 5 |
| `dashboard` | 60 | 18 | 25 | 17 |
| `meetings` | 90 | 48 | 35 | 7 |
| `timeoff` | 74 | 40 | 27 | 7 |
| `workflow` | 90 | 56 | 20 | 14 |
| `attendance` | 62 | 33 | 27 | 2 |
| `recruit` | 87 | 59 | 24 | 4 |
| `training` | 76 | 51 | 19 | 6 |
| `requests` | 92 | 68 | 23 | 1 |
| `portal` | 48 | 27 | 9 | 12 |
| `onboarding` | 68 | 48 | 17 | 3 |
| `delegation` | 30 | 15 | 13 | 2 |
| `esign` | 52 | 43 | 8 | 1 |
| `booking` | 84 | 76 | 6 | 2 |
| `tables` | 90 | 82 | 6 | 2 |
| `payroll` 🔒 | 81 | 74 | 7 | 0 |
| `drive` | 88 | 83 | 4 | 1 |
| `chat` | 61 | 58 | 2 | 1 |
| `goals` | 44 | 41 | 3 | 0 |
| `hrm` 🔒 | 114 | 111 | 3 | 0 |
| `gpmb` 🔒 | 65 | 63 | 2 | 0 |
| `assets` | 83 | 82 | 0 | 1 |
| `citizen` 🔒 | 99 | 98 | 1 | 0 |
| `automation` | 46 | 46 | 0 | 0 |
| `ipm` 🔒 | 111 | 111 | 0 | 0 |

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

1. ~~Gộp 13 nhánh~~ đã xong.
2. ~~Chấm điểm lại các bảng~~ đã xong. Việc tiếp: sửa các lỗi giao diện phát hiện khi chấm (đối tượng nhận bài ở `news`, lưu cấu hình dự án ở `tasks`, đọc sai dữ liệu ở `docs`).
3. **E1 quên mật khẩu** — đây là thứ khóa người dùng ra ngoài hệ thống, không phải thiếu tính năng.
4. **D1** 47 mục máy chủ (ưu tiên `can_delete` của tệp và bình luận — đang sai quyền ở cả hai chiều).
5. **A2** chép tệp phân công khi triển khai.
6. Phần C còn lại, chia gói theo phân hệ như các gói 01–20.
7. **E2** đo tải, **E3/E4** tài liệu.
8. **D2** và **A3/A4** — để sau cùng, cần HCTH quyết trước.
