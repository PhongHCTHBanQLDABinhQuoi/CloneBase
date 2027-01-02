# DANH SÁCH TỔNG — mọi việc còn lại để hoàn thành hệ thống

*Lập ngày 25/12/2026. Một bản duy nhất, gộp mọi nguồn: 28 bảng đối chiếu, `CON-THIEU.md`,
`THIEU-API.md`, `CON-ROI-XUONG-NODE.md`, và các mục rà soát bảo mật / vận hành.*

---

## 0. Đang ở đâu

| | |
|---|---|
| Phân hệ | 29 |
| Tuyến API cấp phân hệ cổng Rust phục vụ trực tiếp | ~1.430 / ~1.445 (≈ 99%) *(`[ƯỚC — mốc 25/12, không kèm lệnh tái lập]`)* |
| Kiểm thử Rust | 23 + 290 đạt, 0 hỏng |
| Kiểm thử hợp đồng | **34/34 bộ, 7.313 đạt / 0 hỏng ở lượt cổng Rust; 6.162 / 0 ở lượt Node** *(đo 02/01/2027; con số 4.289 cũ là của trước khi bổ sung các bộ mới)* |
| Kiểm thử đầu-cuối xuyên phân hệ | 42/42 đạt (7 mạch nghiệp vụ) |
| Bộ đối chiếu Node↔Rust | đủ 29 phân hệ (11 bộ mới bổ sung) |
| Giao diện `/ui` phủ chức năng | **100% trên 2.251 dòng của 29 bảng** *(`[ĐO LẠI BẰNG MÁY 02/01/2027 — đếm lại cột 5 của cả 29 bảng: 2.251 "Có", 0 "Một phần", 0 "Thiếu"; không phải so với Base/Lark]`)* |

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

## C. Giao diện — ĐÃ XONG (đo lại bằng máy 02/01/2027)

**Mục này trước ghi "610 việc (130 thiếu, 480 một phần)" — con số của ngày 25/12/2026, nay đã sai.**
Các đợt sau đó đã vá hết. Đếm lại cột 5 của cả 29 bảng bằng máy (không gõ tay):

| | Số dòng |
|---|---|
| **Có** | **2.251** |
| Một phần | 0 |
| Thiếu | 0 |
| **Tổng** | **2.251** |

`node platform-rust/scripts/sinh-con-thieu.mjs` chạy lại cho ra: **0 thiếu, 0 một phần, 0/29 phân hệ
còn việc**. 20 dòng "Một phần" cuối cùng đã đo từng dòng ngày 02/01/2027: 18 dòng hóa ra **đã có từ
trước** (chỉ chưa ai sửa bảng), 1 dòng vừa vá (đóng/mở kênh tin tức), 1 dòng **không làm** (đồng bộ
lịch sang Google — đẩy dữ liệu nội bộ ra ngoài, trái lệnh thường trực; đã có xuất `.ics` thay thế).

⚠️ **Bài học về chính con số này:** cả "128 việc", "610 việc" rồi "0 việc" đều **đếm từ bảng tự chấm**,
mà bảng thì người ghi. Con số chỉ đáng tin khi **đếm bằng máy từ mã nguồn**, không phải từ bảng. Xem
thêm `DO-LAI-VUA-THAP.md` — cột "Cần máy chủ" của nó từng bịa ra 54/135 dòng việc không có thật.

---

## D. Máy chủ còn thiếu

### D1. `THIEU-API.md` — ĐÃ ĐO LẠI BẰNG MÁY 02/01/2027: **hết việc**

Rút 45 tên tuyến trong tệp đó rồi đối chiếu với bảng tuyến thật của Rust: **42 tuyến CÓ**,
`POST /api/meetings/{id}/guests/send` cố ý để Node (gửi thư), `GET /api/portal/summary` chưa bao giờ
là tuyến thật (chỉ là một đề nghị), `GET /api/chat/presence` là khoảng cách thật duy nhất — **đã vá**
(commit `1cd1401`).

Hai mục từng ghi là "nặng nhất" đều **SAI**:

- `GET /api/files` **CÓ** trả `can_delete` và `locked_for_signing` theo từng tệp
  (`core_files.rs:214`). Lý do trước đây tưởng thiếu: phép kiểm của chúng chỉ chạy khi có biến
  `CONTRACT_FILES_FLAGS=1`, **mà không nơi nào đặt biến đó** — nên chúng CHƯA TỪNG chạy trong cổng
  kiểm, và không ai thấy là đã có. Đã bật ở lượt Rust (`gate-mod.ps1`), bộ `core` 465 → 468 đạt.
  Đây đúng là chỗ LỆNH THƯỜNG TRỰC số 2 nói: tệp đang trình ký khóa xóa kể cả admin.
- Bước *"Cấp số, ngày ban hành"*: `esign.rs` chặn là **cố ý** — số và ngày ban hành do văn thư cấp
  sau khi ký xong, không giao cho một bước trong phiếu trình ký.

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
| ~~Quên mật khẩu~~ | **Đã có** (ghi nhầm trước đây): màn đăng nhập và trang đặt lại ở `/ui`, tuyến `POST /api/auth/forgot` + `/reset` ở Node. Chỉ hiện khi đã cấu hình gửi thư. | Cần thử gửi thư thật khi triển khai. |
| **Tải nặng thật** | ✅ **ĐÃ ĐO 02/01/2027** — công cụ `platform-rust/scripts/do-tai.mjs`: dựng CSDL tạm, bơm 87.500 bản ghi một năm vận hành (17.000 công việc, 43.000 thông báo, 12.000 tệp, 9.000 ý kiến, 6.500 phiếu quy trình) rồi đo p50/p95 của 14 tuyến danh sách. **Tìm ra một chỗ chậm thật và đã vá:** `GET /api/tasks` mất **21 giây** (21.126 ms ở chính SQLite) vì hai truy vấn con tương quan phải quét cả bảng cho từng dòng; thêm hai chỉ mục (`0923_chi_muc_do_tai.sql`) → **212 ms**. 13 tuyến còn lại đều dưới 300 ms ở p95. | Đây đúng là lớp lỗi “nhanh lúc rỗng, đứng hẳn sau vài tháng”. |
| **Tài liệu vận hành & bàn giao** | `docs/04-HUONG-DAN-CAI-DAT-VAN-HANH.md` có, nhưng chưa rà lại sau toàn bộ đợt này. | Người tiếp quản cần biết cách cài, sao lưu, phục hồi, xử lý sự cố. |
| **Hướng dẫn người dùng cuối** | ✅ **ĐÃ CÓ 02/01/2027** — `docs/09-HUONG-DAN-SU-DUNG.md`, sắp xếp theo **việc cần làm** chứ không theo tên phân hệ, kèm bảng xử lý trục trặc thường gặp. Mọi con số trong đó (5 lần sai khóa 15 phút…) đọc từ mã, không phỏng đoán. | 29 phân hệ, cán bộ không tự mò ra được. |

Đã có sẵn, **không cần làm lại** (đã kiểm): sao lưu & phục hồi, nhật ký kiểm toán, xác thực hai lớp,
xuất Excel, thông báo trong hệ thống, lớp in A4 theo Nghị định 30/2020.

---

## F. Thứ tự đề nghị

1. ~~Gộp 13 nhánh~~ đã xong.
2. ~~Chấm điểm lại các bảng~~ đã xong. Việc tiếp: sửa các lỗi giao diện phát hiện khi chấm (đối tượng nhận bài ở `news`, lưu cấu hình dự án ở `tasks`, đọc sai dữ liệu ở `docs`).
3. ~~Quên mật khẩu~~ đã có sẵn.
4. **D1** 47 mục máy chủ (ưu tiên `can_delete` của tệp và bình luận — đang sai quyền ở cả hai chiều).
5. **A2** chép tệp phân công khi triển khai.
6. Phần C còn lại, chia gói theo phân hệ như các gói 01–20.
7. **E2** đo tải, **E3/E4** tài liệu.
8. **D2** và **A3/A4** — để sau cùng, cần HCTH quyết trước.
