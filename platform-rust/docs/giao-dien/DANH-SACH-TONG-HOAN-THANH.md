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

### D2. Tuyến còn ở Node — ĐÃ ĐẾM BẰNG MÁY 02/01/2027: **7 tuyến, 6 là cố ý**

Quét toàn bộ bảng tuyến Rust, tách hai loại: `any(proxy_handler)` (Rust KHÔNG phục vụ, chuyển hết
sang Node) và `.fallback(proxy_handler)` (Rust phục vụ, chỉ chuyển tiếp phương thức khác).

**Chuyển tiếp hoàn toàn — 7 tuyến:**

| Tuyến | Vì sao |
|---|---|
| `/api/admin/backups/{name}/restore` | Khôi phục sao lưu: Node sở hữu tiến trình ghi đè tệp CSDL. Cố ý. |
| `/api/admin/mail/test` | Gửi thư thật qua hàng đợi thư của Node. Cố ý (WAVE 8.4: Node là worker nền). |
| `/api/admin/webhooks/process` | Worker webhook chạy ở Node. Cố ý. |
| `/api/admin/webhooks/{id}/test` | nt. |
| `/api/admin/webhooks/deliveries/{id}/resend` | nt. |
| `/api/esign/{id}/number` | Cấp số, ngày ban hành do văn thư làm sau khi ký. Cố ý. |
| `/api/admin/{*rest}` | Lưới bắt-tất-cả cho tuyến admin chưa port. Đã đối chiếu 49 tuyến admin của Node: **45 có ở Rust**, còn `api-docs`, `handover`, `handover/hooks`, `handover/preview` — mà bàn giao ở Rust làm qua `/api/hrm/handover/{uid}`, đủ chức năng và còn rộng hơn (15 nhóm việc, nay 19). |

**Cái cũ ghi “~31 tuyến lõi còn ở Node” là SAI:** `/api/me/*`, `/api/notifications/*`, `/api/files`,
`/api/comments`, `/api/search`, `/api/directory/*`, `/api/home/summary`, `/api/avatars` **đều đã
sang Rust** (`PORTED_CORE=directory,comments,files,search,home,notifications`, và `/api/me/*` +
`/api/avatars` nằm trong `account.rs`). 25 tuyến còn lại chỉ có `.fallback` cho phương thức khác —
tức Rust phục vụ, không phải Node.

---

## E. Mảng chưa ai chạm

| Việc | Trạng thái đã xác minh | Vì sao cần |
|---|---|---|
| ~~Quên mật khẩu~~ | **Đã có** (ghi nhầm trước đây): màn đăng nhập và trang đặt lại ở `/ui`, tuyến `POST /api/auth/forgot` + `/reset` ở Node. Chỉ hiện khi đã cấu hình gửi thư. | Cần thử gửi thư thật khi triển khai. |
| **Tải nặng thật** | ✅ **ĐÃ ĐO 02/01/2027** — công cụ `platform-rust/scripts/do-tai.mjs`: dựng CSDL tạm, bơm 87.500 bản ghi một năm vận hành (17.000 công việc, 43.000 thông báo, 12.000 tệp, 9.000 ý kiến, 6.500 phiếu quy trình) rồi đo p50/p95 của 14 tuyến danh sách. **Tìm ra một chỗ chậm thật và đã vá:** `GET /api/tasks` mất **21 giây** (21.126 ms ở chính SQLite) vì hai truy vấn con tương quan phải quét cả bảng cho từng dòng; thêm hai chỉ mục (`0923_chi_muc_do_tai.sql`) → **212 ms**. 13 tuyến còn lại đều dưới 300 ms ở p95. | Đây đúng là lớp lỗi “nhanh lúc rỗng, đứng hẳn sau vài tháng”. |
| **Tài liệu vận hành & bàn giao** | ✅ **ĐÃ RÀ 02/01/2027** — thêm mục 6b: hệ thống nay chạy **hai tiến trình** (Rust phục vụ HTTP cổng 8080, Node làm worker nền cổng 8081, chung `data\app.db`), bảng **tên biến môi trường của Rust khác bản Node** (`DATABASE_URL` chứ không phải `DB_PATH`, `BIND_ADDR` chứ không phải `PORT` — đặt sai thì mở nhầm CSDL và mọi lần đăng nhập đều hỏng, trông y như sai mật khẩu), lệnh cài hai dịch vụ Windows theo đúng thứ tự, cách kiểm `/health` để biết đang chạy bản nào, và bước cập nhật exe. | Người tiếp quản làm theo bản cũ sẽ chỉ chạy Node một mình. |
| **Hướng dẫn người dùng cuối** | ✅ **ĐÃ CÓ 02/01/2027** — `docs/09-HUONG-DAN-SU-DUNG.md`, sắp xếp theo **việc cần làm** chứ không theo tên phân hệ, kèm bảng xử lý trục trặc thường gặp. Mọi con số trong đó (5 lần sai khóa 15 phút…) đọc từ mã, không phỏng đoán. | 29 phân hệ, cán bộ không tự mò ra được. |

Đã có sẵn, **không cần làm lại** (đã kiểm): sao lưu & phục hồi, nhật ký kiểm toán, xác thực hai lớp,
xuất Excel, thông báo trong hệ thống, lớp in A4 theo Nghị định 30/2020.

---

## F. Thứ tự đề nghị — CẬP NHẬT 02/01/2027

1. ~~Gộp 13 nhánh~~ đã xong.
2. ~~Chấm điểm lại các bảng~~ đã xong.
3. ~~Quên mật khẩu~~ đã có sẵn.
4. ~~**D1** mục máy chủ~~ đã xong: đo lại bằng máy cho thấy 42/45 tuyến đã có, lỗ duy nhất đã vá, và
   `can_delete` của tệp **vẫn luôn đúng** — cái tưởng sai là vì phép kiểm của nó chưa từng chạy.
5. ~~**E2** đo tải~~ đã xong (và đã vá chỗ chậm 21 giây → 212 ms bằng hai chỉ mục riêng phần).
6. ~~**E3/E4** tài liệu~~ đã xong: hướng dẫn người dùng cuối mới, tài liệu vận hành đã rà lại.
7. ~~**D2**~~ đã xong: đếm bằng máy ra **7 tuyến**, 6 là cố ý — con số "~31 tuyến lõi" trước đây là sai.
8. **A2 / A3 / A4** — **CHỜ HCTH QUYẾT**, không ai khác làm thay được:
   - **A2**: chép `data/phan-cong.json` vào thư mục dữ liệu đang chạy (đụng cấu hình hệ thống thật).
   - **A3**: `migrations/0007_assets.sql` còn một tên thật; sửa tệp di trú đã chạy sẽ làm lệch mã kiểm
     tra (checksum) của mọi bản cài hiện có.
   - **A4**: lịch sử Git còn danh tính ở các commit cũ, mà kho này **công khai**; viết lại lịch sử là
     việc không đảo ngược.

### Việc mã: đã hết
Tính đến 02/01/2027, **không còn dòng việc mã nào chưa làm** trong các bảng đối chiếu của dự án:
danh mục 134 dòng đã đóng (✅131 · ❌3 đều là việc hợp đồng/phần cứng, không phải mã), toàn bộ mục ❌
của năm bảng đối chiếu đã vá hoặc đã ghi rõ lý do **cố ý không làm**, và mã nguồn Rust không còn dòng
`TODO` nào. Ba mục A2/A3/A4 ở trên là quyết định của người, không phải việc lập trình.
