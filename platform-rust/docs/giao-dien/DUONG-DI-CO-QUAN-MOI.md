# Đường đi của một cơ quan mới: từ trắng tới chạy được

> Lập ngày **30/12/2026** *(cập nhật ghi chú A5/A6 ở Đợt dài 7 — giữ nguyên mâu thuẫn Cách C vs Cách A chờ HCTH quyết)*. Mục đích: nhìn thẳng xem giữa *"đang chạy cho 1 cơ quan"* và *"bán được cho
> cơ quan thứ hai"* còn cách bao xa — **không tô hồng**.
>
> **Nguồn bằng chứng (chỉ trong `platform-rust/docs/`):**
> [QUYET-DINH-DA-DON-VI.md](QUYET-DINH-DA-DON-VI.md) (chốt cách **C**: mỗi cơ quan một CSDL + mặt phẳng
> điều khiển), [SOAT-MOT-CO-QUAN.md](SOAT-MOT-CO-QUAN.md) (đo 4.848 SQL / 246 `settings` / 38 unique),
> [CAI-BAN-DA-DON-VI.md](CAI-BAN-DA-DON-VI.md), [admin.md](admin.md) (chấm ngày 25–26/12), và
> [MOCKUP-MAT-PHANG-DA-CO-QUAN.md](MOCKUP-MAT-PHANG-DA-CO-QUAN.md).  
> **Ranh giới:** không mở mã xác thực/phân quyền (`auth*`, `rbac.rs`), không mở `crates/`, `server/`,
> không đụng 5 phân hệ vùng cấm.

---

## 0. Tóm tắt ngắn gọn cho HCTH

- **Bên trong 1 cơ quan (sau khi đã có CSDL riêng):** nền quản trị khá đầy đủ (`admin.md` 118/118
  mục `/ui`, có nhập CSV người dùng, dựng vai trò tự do, cấu hình `org.*`, SMTP, logo, ngày lễ, nhóm).
- **Lớp đa cơ quan (từ số 0 tới lúc mở được cơ quan thứ hai):** *(Cập nhật 30/12 chiều)* **A5 (`4d3d53a`) và A6 (`35bb66e`) đã xong phần máy** — đã có bộ định tuyến theo tên miền `dinh-tuyen` theo **Cách A** (mỗi cơ quan một tiến trình + thư mục dữ liệu riêng, tên miền lạ trả **`421`**), lệnh tạo/xóa cơ quan một thao tác và luồng **liên kết đặt mật khẩu một lần** (không còn ghi mật khẩu ra tệp). Tuy nhiên **chưa có giao diện web** quản trị nhiều cơ quan (mới có mockup `qt-*.html`, `dieu-khien-*.html`, `a6-*.html`).
- **Lưu ý mâu thuẫn tài liệu:** tài liệu gốc ngày 29/12 (`QUYET-DINH-DA-DON-VI.md`) ghi chốt **Cách C**, trong khi `A5-BA-CACH-DINH-TUYEN.md` (`4d3d53a`) dựng **Cách A** — **chờ HCTH xác nhận chính thức** (không tự chọn bên tại đây; xem [NHAT-KY-SOAT-SO-LIEU.md](NHAT-KY-SOAT-SO-LIEU.md) §7.2).

---

## 1. Mười hai bước theo thứ tự thời gian (từ trắng → vận hành thật)

Ký hiệu trạng thái:
- **Đã có** — đã có tuyến/màn dùng được bên trong 1 cơ quan (theo tài liệu kiểm chứng).
- **Mới có mockup** — đã có thiết kế/HTML tĩnh trong `mockups/`, chưa nối backend.
- **Còn làm tay / chưa có** — chưa tìm thấy bằng chứng đã có trong `platform-rust/docs/`.

| # | Bước | Việc cụ thể phải xảy ra | Ta **đã có** đường nào? | Chỗ **còn phải làm tay / thiếu** |
|---:|---|---|---|---|
| **1** | **Tạo bản ghi cơ quan ở mặt phẳng điều khiển** | Sinh mã cơ quan, tên, tên miền dự kiến, trạng thái (*Đang khởi tạo → Hoạt động*) | **Mới có mockup** (A4 [danh-ba-co-quan.html](../../../mockups/danh-ba-co-quan.html), A6 [tao-co-quan-moi.html](../../../mockups/tao-co-quan-moi.html)) | **Chưa có CSDL mặt phẳng điều khiển** và chưa có khái niệm `super_admin` (`QUYET-DINH-DA-DON-VI.md`:42) |
| **2** | **Khởi tạo CSDL riêng + chạy migration** | Tạo tệp CSDL trống cho cơ quan thứ 2, áp toàn bộ schema, gieo dữ liệu nền | Cách C cho phép tái dùng nguyên migration vì 0 câu SQL nghiệp vụ phải sửa (`SOAT-MOT-CO-QUAN.md`:31–33) | **Còn làm tay:** chưa có lệnh/API tự tạo CSDL mới và chạy migration lần lượt cho N cơ quan khi vá lỗi (`SOAT-MOT-CO-QUAN.md`:54–56) |
| **3** | **Gắn tên miền → CSDL (cô lập tuyệt đối)** | Trỏ DNS + HTTPS, ánh xạ `Host` vào đúng cơ quan đó; tên miền lạ bị từ chối | **Đã có phần máy (A5 `4d3d53a`, Cách A)** — `dinh-tuyen` định tuyến theo tên miền, tên miền lạ trả **`421`**; **mới có mockup** giao diện (A5 [ten-mien-co-quan.html](../../../mockups/ten-mien-co-quan.html), [qt-suc-khoe-co-quan.html](../../../mockups/qt-suc-khoe-co-quan.html)) | Chưa có giao diện web quản lý tên miền; còn chờ HCTH chốt dứt điểm Cách C (tài liệu cũ) vs Cách A (đã dựng ở A5) |
| **4** | **Bật/tắt phân hệ được dùng (A2)** | Chọn tập phân hệ trong 29 phân hệ (`org.apps_use_allow` / `org.apps_use_block`) | **Mới có mockup** ([cau-hinh-phan-he-co-quan.html](../../../mockups/cau-hinh-phan-he-co-quan.html)) | **Chưa có** chặn tuyến backend và ẩn menu theo cơ quan; `PORTED_MODULES` đang là cờ toàn hệ thống (`CAI-BAN-DA-DON-VI.md`:80; `QUYET-DINH-DA-DON-VI.md`:41) |
| **5** | **Cấu hình thư điện tử SMTP** | Đặt máy chủ SMTP, cổng, TLS/STARTTLS, người gửi, `app_url` (để gửi liên kết mời/nhắc việc) | **Đã có** (`/admin?tab=mail`: `GET/PUT /api/admin/mail`, thử gửi `POST /api/admin/mail/test`, `admin.md`:91–95) | **Lưu ý:** các tuyến `/api/admin/mail` hiện vẫn qua **Node proxy**; chế độ `transport === 'file'` chỉ ghi tệp chứ không gửi thật. **Vòng lặp gà–trứng:** nếu chưa đặt SMTP trước thì bước 6 (gửi liên kết kích hoạt admin đầu tiên) phải xử lý tay |
| **6** | **Tạo tài khoản admin đầu tiên của cơ quan** | Cấp quyền quản trị cho đúng cơ quan đó qua liên kết một lần (không ghi mật khẩu ra tệp) | **Đã có phần máy (A6 `35bb66e`)** — tạo cơ quan một thao tác và cấp **liên kết đặt mật khẩu một lần**; **mới có mockup** (`a6-moi-admin-dau-tien.html`, `qt-tao-co-quan-moi.html`) | Chưa có giao diện web khởi tạo cơ quan & gửi lại liên kết; bên trong cơ quan dùng `POST /api/admin/users` (`admin.md`:35) |
| **7** | **Nhận diện đơn vị & logo** | Đặt `org.name`, `org.short_name`, `org.parent`, `org.app_name`, `org.tax_code`, `org.address`, `org.director_user_id`, tải logo, đặt giờ làm việc | **Đã có** (`/admin?tab=settings`: `GET/PUT /api/admin/settings`, `POST/DELETE /api/admin/logo`, `admin.md`:80–85) | **Lưu ý:** `PUT /api/admin/settings` và tải/xóa logo còn qua **Node proxy**; chưa tự đồng bộ thanh trên cùng ngay sau khi đổi logo (`admin.md`:85). Chưa có bước điền sẵn từ wizard A6 |
| **8** | **Dựng sơ đồ phòng ban & chức danh** | Tạo cây phòng ban (`parent_id`, trưởng/phó/lãnh đạo phụ trách) và chức danh | **Đã có** (`/admin?tab=org`: `POST/PUT/DELETE /api/admin/departments`, `positions`, `admin.md`:60–64) | **Còn làm tay:** chưa có nhập hàng loạt phòng ban/chức danh từ CSV trong `admin.md`; `GET /api/directory/departments` & `positions` vẫn qua **Node proxy**. *(Cũng cần kiểm lại nhóm mẫu mặc định theo loại cơ quan — xem `MOCKUP-MAT-PHANG-DA-CO-QUAN.md`:48)* |
| **9** | **Dựng vai trò & ma trận phân quyền** | Tạo vai trò tùy chỉnh, gán quyền theo phân hệ, chia phạm vi phòng ban | **Đã có vai trò phẳng** (`POST/PUT/DELETE /api/admin/roles`, lưới `RoleMatrix.vue`, `admin.md`:70–74; `CAI-BAN-DA-DON-VI.md`:81). **Mockup A3** ([cay-vai-tro-phan-cap.html](../../../mockups/cay-vai-tro-phan-cap.html)) | **Chưa có vai trò phân cấp** (`parent_role_id`, `management_scope`, `phạm_vi(con) ⊆ phạm_vi(cha)`). Một số luồng đặc thù vẫn gọi thẳng tên vai trò (`CAI-BAN-DA-DON-VI.md`:68 — 7 chỗ) |
| **10** | **Nhập danh bạ người dùng & nhóm công tác** | Nhập hàng loạt nhân sự, gán phòng ban, chức danh, người quản lý trực tiếp, nhóm ngoài phòng ban | **Đã có** (`/admin?tab=users`: `POST /api/admin/users/import` CSV/TSV; `GET/POST/PUT /api/groups`, `admin.md`:44,111–113) | **Còn làm tay:** các tuyến `/api/groups` còn qua **Node proxy**. Phải nhập xong phòng ban/chức danh (bước 8) rồi mới nhập được người dùng có liên kết đúng; nếu có `job_group` mặc định thì vẫn theo quy tắc đang dùng ở `admin.md`:35 |
| **11** | **Khai báo ngày nghỉ lễ & chính sách sao lưu** | Khai ngày lễ dương lịch/âm lịch/làm bù của năm, bật sao lưu tự động và giới hạn API | **Đã có** (`/admin?tab=holidays`: `bulk` 400 dòng + `copy` ngày dương lịch cố định; `backup.auto/time/keep`, `api.rate_per_minute`, `admin.md`:82,101–105) | **Lưu ý vận hành:** ngày âm lịch/nghỉ bù phải khai tay hằng năm; sao lưu ở mức **1 CSDL** đã có, còn lịch sao lưu/phục hồi đồng loạt cho **N cơ quan** thì chưa có |
| **12** | **Đặt khuôn nghiệp vụ & mẫu dữ liệu đầu vào** | Đặt khuôn cho các phân hệ cơ quan bật: bảng dữ liệu, đề xuất, quy trình, văn bản, tài sản, cuộc họp, công việc, mục tiêu, kho tài liệu, cổng nội bộ… | **Một phần:** các trình dựng sẵn trong từng phân hệ (ví dụ 26 tuyến `tables`, trình dựng `requests`/`workflow`) + **14 mockup cấu hình khuôn** (`mockups/cau-hinh-khuon-*.html`) | **Còn làm tay / thiếu:** mẫu quy trình *"Nạp bộ mẫu chuẩn"* hiện mang nghiệp vụ của cơ quan đầu tiên (`CAI-BAN-DA-DON-VI.md`:82); **tầng `default_config()` + `deep_merge`** chưa nhân rộng ra đủ các phân hệ cần tùy biến (`BANG-DOI-CHIEU-CUOI.md` §3); chưa có gói mẫu theo loại cơ quan (sở/phòng/đơn vị sự nghiệp) |

---

## 2. Chỗ nghẽn thật sự trước khi bán cho cơ quan thứ hai

Nếu xếp theo thứ tự chặn đường (không làm thì cơ quan thứ 2 **không thể** mở gọn theo cách C):

1. **T1 — Chân bàn đa cơ quan (bước 1, 2, 3, 4, 6, 9):** chưa có CSDL mặt phẳng điều khiển, chưa có
   bộ định tuyến theo tên miền, chưa có cờ bật/tắt phân hệ theo cơ quan, chưa có quy trình tự khởi
   tạo CSDL + migration hàng loạt, và vai trò quản trị chưa phân cấp theo phạm vi cơ quan/đơn vị.
2. **T2 — Nhân khuôn + gỡ dấu vết khách hàng số 1 (bước 12):** tách bộ mẫu quy trình/cấu hình mặc
   định theo loại cơ quan; nhân rộng `default_config()` + `deep_merge` sang các phân hệ cần cấu hình
   riêng thay vì đóng cứng trạng thái/loại.
3. **Phụ thuộc Node proxy còn sót — ĐÃ ĐO LẠI ngày 31/12/2026 trên `main`** *(thay cho bản chấm
   25–26/12 vốn tự ghi "cần kiểm lại"; cách đo: liệt kê mọi `route("/api/...")` trong
   `crates/platform-web/src/` rồi lọc những đường khai `any(proxy::proxy_handler)`)*:

   | Đường | 25–26/12 ghi | **Đo 31/12** |
   |---|---|---|
   | `PUT /api/admin/settings` | Node proxy | **Rust** (đợt ghi 1, `a233494`) |
   | `GET/PUT /api/admin/mail` | Node proxy | **Rust** (đợt ghi 1) |
   | `POST /api/admin/mail/test` | Node proxy | **vẫn Node** — khai `any(proxy)` rõ ràng |
   | `POST/DELETE /api/admin/logo` | Node proxy | **vẫn Node** — *không khai gì*, rơi xuống `{*rest}` |
   | `GET /api/directory/departments\|positions` | Node proxy | **Rust** (`get` đã khai) |
   | `/api/groups` | Node proxy | **Rust** |

   Toàn bộ đường `admin`/`directory`/`groups` còn để Node, tính cả bắt-tất: **6 chỗ** —
   `backups/{name}/restore`, `mail/test`, `webhooks/process`, `webhooks/{id}/test`,
   `webhooks/deliveries/{id}/resend`, và `{*rest}`.

   > ⚠️ **Hai kiểu "còn ở Node" khác hẳn nhau.** Khai `any(proxy)` là **cố ý** chuyển tiếp.
   > *Không khai gì* (như `logo`) là rơi xuống bắt-tất — cùng kết quả, nhưng không ai quyết, nên
   > nó cũng sẽ im lặng đổi hành vi nếu sau này có người khai một đường trùng tiền tố.

---

## 3. Giới hạn kiểm chứng của tài liệu này

- Toàn bộ mục **"Đã có"** lấy từ [admin.md](admin.md) (mốc 25–26/12/2026) và các tệp kiến trúc
  29/12 trong `platform-rust/docs/giao-dien/`. **Chưa** mở mã nguồn `crates/`/`server/`/`web/` nên
  không khẳng định lại những tuyến nào đã rời Node proxy sau ngày 26/12.
- **Không** đề cập chi tiết thiết kế mật khẩu, phiên, 2FA hay cấu trúc RBAC nội bộ để giữ ranh giới
  lane Thiết kế.
- Các bước liên quan đến hạ tầng bên ngoài (cấp phát tên miền DNS, chứng chỉ TLS, dịch vụ SMTP thật,
  chữ ký số CA chuyên dùng) đều là **việc vận hành bắt buộc nằm ngoài mã ứng dụng**.

---

## 4. Đã đo bằng mã — trả lời câu hỏi §2 mục 3 (30/12/2026, chiều)

§2 mục 3 nói *"cần kiểm lại xem từ 26/12 tới nay đã chuyển sang Rust hết chưa"*. Đã đo trực tiếp
trên bộ định tuyến Rust. Kết quả **không phải "đã xong"**, mà là một hình khác hẳn:

| Tuyến | Đọc (GET) | Ghi (PUT/POST/DELETE) |
|---|---|---|
| `/api/admin/settings` | ✅ Rust (`admin.rs:597`) | ✅ **Rust** *(đợt 1, `a233494` — 31/12 02:56; giữ 23 khóa)* |
| `/api/admin/mail` | ✅ Rust (`admin/platform.rs:33`) | ✅ **Rust** *(đợt 1, `a233494` — 31/12 02:56)* |
| `/api/admin/mail/test` | — | ⏸️ **Cố ý để Node** — gửi thư thật đi qua hàng đợi thư của Node (WAVE 8.4: Node là worker nền). Không phải khoảng cách. |
| `/api/admin/mail/retry` | — | ✅ Rust |
| `/api/directory/departments` | ✅ Rust (`core_directory.rs:30`) | ✅ **Rust** — *đo lại 02/01/2027:* GET do Rust phục vụ trọn vẹn (kể cả lọc phạm vi của khách, `core_directory.rs:174`). `.fallback` chỉ bắt phương thức khác, mà Node cũng không có phương thức ghi ở đường dẫn này (ghi nằm ở `/api/admin/departments`) ⇒ ghi chú cũ SAI. |
| `/api/directory/positions` | ✅ Rust (`core_directory.rs:31`) | ✅ **Rust** — như trên, ghi chú cũ SAI. |
| `/api/groups` | ✅ Rust | ✅ **Rust trọn bộ** (`groups.rs:31–36`: thêm, sửa, xóa, thành viên, vai trò) |
| `/api/admin/logo` | ❌ không có trong Rust | ✅ **Rust** (`admin/platform.rs:43`: đặt và xóa biểu trưng) — đã port, ghi chú cũ lỗi thời. |

> ⚠️ **Đo lại 02/01/2027: bảng này đã lỗi thời — 3 trong 4 dòng ❌ là SAI, dòng thứ tư là cố ý.**
> Giữ nguyên bài học bên dưới vì nó vẫn đúng về cách đọc, nhưng **đừng dùng bảng để giao việc**.
>
> **Quy luật rút ra: đọc đã sang Rust, ghi thì phần lớn chưa.** Đây là hình rất dễ đọc nhầm thành
> "đã chuyển xong", vì tìm tên tuyến trong mã Rust sẽ thấy **có** — nhưng phương thức ghi lại được
> khai thẳng là `proxy_handler`. Tôi đã đọc nhầm đúng kiểu đó một lần trước khi xem kỹ phương thức.

**Nên §2 mục 3 vẫn đúng, và còn đúng hơn tài liệu tưởng:** các bước 5 (SMTP), 7 (nhận diện đơn vị),
8 (phòng ban & chức danh) đều là bước **ghi** cấu hình, mà đường ghi vẫn nằm ở Node. Riêng bước 10
(danh bạ & nhóm công tác) thì phần nhóm công tác **đã xong trọn ở Rust**.

Cách tìm lại phép đo này:

```powershell
Set-Location "platform-rust\crates\platform-web\src"
Select-String -Path *.rs,*\*.rs -Pattern '"/api/admin/(settings|logo|mail)|"/api/directory/|"/api/groups'
```
