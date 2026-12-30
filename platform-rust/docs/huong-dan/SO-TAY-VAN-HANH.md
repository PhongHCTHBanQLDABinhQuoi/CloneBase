# Sổ tay vận hành — cài đặt, sao lưu, phục hồi, nâng cấp, theo dõi

> Cập nhật **30/12/2026**. Viết cho **người quản trị máy chủ** nuôi hệ thống cho một hoặc nhiều cơ quan.  
> **Nguyên tắc trung thực:** mọi lệnh và đường dẫn đều lấy trực tiếp từ `platform-rust/scripts/`,
> `server/core/backup.js`, [A5-BA-CACH-DINH-TUYEN.md](../giao-dien/A5-BA-CACH-DINH-TUYEN.md) và
> [admin.md](../giao-dien/admin.md) — **không bịa lệnh không có trong kho**.

---

## 1. Cài đặt & khởi động

### 1.1 Chạy thử nghiệm (KHÔNG dùng cho dữ liệu thật)

Dùng script có sẵn `platform-rust/scripts/chay-thu.ps1` (tự tạo CSDL tạm, từ chối cổng `8080/8081`):

```powershell
# Cần build trước: .\build.ps1 build -p platform-web
.\platform-rust\scripts\chay-thu.ps1
# Hoặc chỉ định cổng/thư mục riêng:
.\platform-rust\scripts\chay-thu.ps1 -NodePort 8601 -RustPort 8600 -ThuMucDuLieu 'D:\tam\cq-thu'
```

- **Dấu hiệu thành công:** in ra `MO TRINH DUYET: http://127.0.0.1:<RustPort>/ui` và PID của Node + Rust.
- **Dấu hiệu hỏng:**
  - `THIEU ...\platform-web.exe` → chưa chạy `.\build.ps1 build -p platform-web`.
  - `CONG ... dang co nguoi nghe` → đổi cổng bằng `-NodePort` / `-RustPort`.
  - `May chu nen KHONG len duoc` hoặc `Cong Rust KHONG len duoc` → mở `<ThuMucDuLieu>\node.err.log` và `rust.err.log`.

### 1.2 Vận hành theo mô hình đa cơ quan (`dinh-tuyen` — Cách A)

Mỗi cơ quan là **một thư mục dữ liệu + một tiến trình cổng Rust riêng** (khoảng ~30 MB private mỗi
cơ quan khi tải nhẹ — `A5-BA-CACH-DINH-TUYEN.md`:27).

```powershell
$env:CONTROL_DB = 'D:\du-lieu\danh-ba.db'
.\target\debug\dinh-tuyen.exe them cq-a "Co quan A" 'D:\du-lieu\cq-a' cq-a.example.vn http://127.0.0.1:8081
$env:DINH_TUYEN_BIND = '127.0.0.1:8090'
.\target\debug\dinh-tuyen.exe
```

- **Biến bắt buộc đặt đúng trước khi chạy (`A5-BA-CACH-DINH-TUYEN.md`:94–99):**
  - `PORTED_MODULES`, `PORTED_CORE` đặt cho `dinh-tuyen` (để trống = không bật phân hệ Rust nào!).
  - Trong `<thư-mục>/co-quan.env`: sao chép `DEFAULT_PASSWORD` và `INTERNAL_EVENT_SECRET` (thiếu khóa sự kiện thì Node không nhận thông báo/tự động hóa từ Rust).
  - Nếu đặt HTTPS/reverse proxy phía trước: bật `TRUST_PROXY=true` (`dinh-tuyen` **không** tự làm TLS và **không** tự khởi chạy Node).
- **Dấu hiệu hỏng:**
  - Trình duyệt trả mã **`421`** → tên miền chưa khai trong `CONTROL_DB` hoặc cơ quan đang ngừng (không có cơ quan mặc định).
  - Lệnh `them` từ chối → thư mục chưa có `app.db`, hoặc hai cơ quan dùng chung/lồng thư mục, hoặc trỏ chung một địa chỉ Node.

---

## 2. Sao lưu (Backup)

Hệ thống hiện lưu mỗi bản sao lưu tại `<thư-mục>/backups/backup-<YYYYMMDD-HHMMSS>-<kind>/` gồm:
- `app.db` — ảnh chụp nhất quán tạo bằng SQLite `VACUUM INTO` (`server/core/backup.js`:41).
- `uploads/` — bản sao đầy đủ thư mục tệp tải lên (nếu tồn tại).
- `info.json` — loại (`manual` / `auto` / `pre-restore`), ghi chú, thời điểm, kích thước.

*(Lưu ý: `co-quan.env`, `.env`, và `CONTROL_DB` **không** nằm trong bản sao lưu này — phải sao lưu riêng!)*

### Cách thực hiện
- **Trên giao diện:** **Quản trị hệ thống → Sao lưu** (`/admin?tab=backups`) → **Sao lưu ngay** (nên nhập ghi chú trước mỗi đợt nâng cấp). Bật **Sao lưu tự động** và đặt giờ chạy + số bản giữ lại (`backup.keep`, mặc định `14`, tại `/admin?tab=settings`).
- **Sao chép ra ngoài máy chủ (bắt buộc):** định kỳ chép cả thư mục `<thư-mục>/backups/` **và** `co-quan.env`, `CONTROL_DB` sang ổ đĩa hoặc máy chủ khác. *(Chưa có lệnh/giao diện tự đẩy lên đám mây hoặc sao lưu đồng loạt N cơ quan.)*
- **Dấu hiệu hỏng:**
  - Thư mục `backups/` không xuất hiện bản mới theo giờ đã đặt → kiểm tra công tắc `backup.auto` và xem khối **Tác vụ tự động** ở `/admin?tab=backups`.
  - Dung lượng bản sao lưu nhỏ bất thường (thiếu `uploads/`) → kiểm tra đường dẫn `UPLOAD_DIR` (`dinh-tuyen` luôn lấy `<thư-mục>/uploads`).
  - Lỗi tải bản sao lưu hoặc hết dung lượng ổ đĩa → rà soát số bản giữ lại `backup.keep` và dọn bản cũ đã chép ra ngoài.

---

## 3. Phục hồi (Restore) — **đọc kỹ trước khi đụng dữ liệu thật**

### 3.1 Điều gì SẼ MẤT khi phục hồi?

> ⚠️ **Phục hồi là thao tác ghi đè toàn bộ thời điểm dữ liệu về lúc sao lưu.**

1. **Mất toàn bộ dữ liệu nghiệp vụ phát sinh SAU thời điểm bản sao lưu** (văn bản, đề xuất, phiếu quy trình, bảng dữ liệu, bình luận, công việc, biên bản họp, giao dịch tài sản…).
2. **Mất toàn bộ tệp đính kèm trong `uploads/` tải lên SAU thời điểm đó** *(và các tệp cũ bị xóa nhầm trước khi sao lưu sẽ quay lại).*
3. **Mất nhật ký kiểm tra (`audit`), lịch sử đăng nhập, và các thay đổi cấu hình / SMTP / vai trò** thực hiện sau thời điểm đó.
4. **Không ảnh hưởng bởi bản sao lưu:** tệp `co-quan.env`, `.env`, và danh bạ `CONTROL_DB` (nằm ngoài `backup-*/`).
5. **Bẫy riêng nếu thiếu `uploads/` trong bản sao lưu:** trong `server/core/backup.js`:79–83, hệ thống **chỉ** thay `uploads/` nếu bản sao lưu có thư mục con `uploads/`. Nếu thiếu, `uploads/` hiện tại giữ nguyên và có thể **lệch** với `app.db` (tệp mồ côi hoặc bản ghi trỏ tệp không tồn tại).

### 3.2 Cách A — Phục hồi trên giao diện (chỉ khi Node đang chạy cùng)

*Điều kiện: tài khoản có toàn quyền (`*`). Tuyến `POST /api/admin/backups/{name}/restore` hiện vẫn chạy qua **Node proxy** (`admin.md`:154,212).*

1. Báo mọi người dùng tạm ngừng nhập liệu (hệ thống sẽ phát sự kiện SSE `reload` buộc mọi tab tải lại khi xong).
2. Vào **Quản trị hệ thống → Sao lưu** (`/admin?tab=backups`), kiểm tra đúng **tên**, **thời điểm**, **dung lượng** của bản cần phục hồi (nếu chưa chắc, bấm **Tải tệp** cất một bản riêng trước).
3. Bấm **Phục hồi**, gõ đúng chuỗi xác nhận **`PHUC HOI`**.
4. Hệ thống tự tạo một bản an toàn **`pre-restore`** trước, sau đó xóa `app.db-wal` / `app.db-shm`, ghi đè `app.db`, thay `uploads/` (nếu có trong bản sao lưu) và xóa bộ nhớ đệm cấu hình.
5. **Kiểm tra sau phục hồi:** đăng nhập lại, mở 2–3 văn bản/đề xuất có **tệp đính kèm**, mở logo đơn vị, kiểm tra thẻ **Cấu hình** và **Email**.

### 3.3 Cách B — Phục hồi tay khi hỏng nặng / không vào được giao diện

*(Khuyến nghị an toàn hơn nếu có nhiều tiến trình Rust + Node đang cùng mở `app.db`.)*

```powershell
# 1. Dung ca tien trinh Rust va Node cua CO QUAN DO (thay <pid>)
Stop-Process -Id <pid_rust>,<pid_node> -Force

# 2. Cat trang thai hien tai ra mot thu muc an toan (KHONG xoa thang!)
$data = 'D:\du-lieu\cq-a'
$src  = "$data\backups\backup-YYYYMMDD-HHMMSS-auto"
Copy-Item "$data\app.db" "$data\app.db.truoc-phuc-hoi" -Force

# 3. Xoa tep phu SQLite WAL/SHM de tranh tron trang du lieu cu!
Remove-Item "$data\app.db-wal","$data\app.db-shm" -Force -ErrorAction SilentlyContinue

# 4. Chep CSDL va thu muc uploads tu ban sao luu
Copy-Item "$src\app.db" "$data\app.db" -Force
if (Test-Path "$src\uploads") {
  Remove-Item "$data\uploads" -Recurse -Force -ErrorAction SilentlyContinue
  Copy-Item "$src\uploads" "$data\uploads" -Recurse
}
# 5. Khoi dong lai tien trinh cua co quan do va kiem tra /health
```

- **Dấu hiệu phục hồi hỏng:**
  - Giao diện báo *"Bản sao lưu thiếu tệp CSDL"* → thư mục `backup-*/` không có `app.db`.
  - Mở được hệ thống nhưng **tải tệp đính kèm báo 404** → `uploads/` bị lệch hoặc thiếu trong bản sao lưu.
  - Lỗi SQLite hỏng tệp / dữ liệu cũ trộn lẫn → quên xóa **`app.db-wal` / `app.db-shm`** trước khi chép `app.db` mới, hoặc chưa dừng tiến trình đang mở tệp.
  - **Cần quay ngược lại:** lấy chính bản `pre-restore` (Cách A) hoặc tệp `app.db.truoc-phuc-hoi` (Cách B).

---

## 4. Nâng cấp phiên bản

*(Chưa có trình tự động nâng cấp / rollback đồng loạt cho N cơ quan; làm từng bước như sau.)*

1. **Sao lưu trước khi nâng cấp:** vào `/admin?tab=backups` bấm **Sao lưu ngay** (ghi chú số phiên bản cũ) và chép thêm `co-quan.env`.
2. **Dựng bản mới:** biên dịch gói mới bằng `.\build.ps1 build -p platform-web` (từ mã nguồn đã kéo về).
3. **Chạy thử ngoài dữ liệu thật** (nếu đổi lớn) bằng `chay-thu.ps1`.
4. **Thay nhị phân & khởi động lại từng cơ quan** (vì chạy Cách A, từng cơ quan độc lập nhau; cơ quan này nâng cấp hỏng không kéo theo cơ quan kia).
5. **Kiểm tra sau nâng cấp:** gọi `/health`, mở `/ui`, kiểm tra `rust.err.log` / `node.err.log`, thử mở tệp đính kèm và kiểm tra hộp **Tác vụ tự động**.
- **Dấu hiệu hỏng:** tiến trình không lên sau 90 giây, lỗi migration trong `rust.err.log`, hoặc mất tính năng do thiếu biến trong `PORTED_MODULES`. Nếu hỏng migration, dừng tiến trình và phục hồi từ bản sao lưu ở bước 1.

---

## 5. Theo dõi hằng ngày

- **Kiểm tra sống/chết:** gọi `http://127.0.0.1:<RustPort>/health` (cổng Rust) và `http://127.0.0.1:<NodePort>/api/meta` (Node nếu đang chạy cùng).
- **Nhật ký tiến trình:** đọc `rust.err.log` và `node.err.log` trong thư mục dữ liệu cơ quan.
- **Theo dõi nghiệp vụ trên giao diện `/admin`:**
  - Thẻ **Email (`?tab=mail`):** theo dõi `pending`, `failed`, `last_error`, và cảnh báo *Chế độ kiểm thử ghi tệp*.
  - Thẻ **Sao lưu (`?tab=backups`):** kiểm tra bản `auto` gần nhất đúng ngày hôm nay + dung lượng tăng hợp lý.
  - Thẻ **Báo cáo sử dụng (`?tab=usage`), Nhật ký (`?tab=audit`), Lịch sử đăng nhập, Phiên:** phát hiện lỗi bất thường hoặc dung lượng tệp tăng đột biến.
  - Thẻ **Webhook (`?tab=webhooks`):** kiểm tra số lượt lỗi hàng đợi gửi ra ngoài.
- **Chưa có sẵn trong kho:** hệ thống giám sát tập trung (Prometheus/Grafana/cảnh báo Telegram tự động) cho nhiều cơ quan — hiện vẫn phải kiểm thủ công hoặc gắn công cụ giám sát hạ tầng bên ngoài.
