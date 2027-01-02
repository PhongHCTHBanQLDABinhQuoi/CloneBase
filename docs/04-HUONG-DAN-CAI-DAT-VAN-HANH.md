# HƯỚNG DẪN CÀI ĐẶT VÀ VẬN HÀNH

Hệ thống Quản trị – Điều hành · Ban QLDA ĐTXD phường Bình Quới

## 1. Yêu cầu
| Hạng mục | Tối thiểu |
|---|---|
| Hệ điều hành | Windows 10/11, Windows Server 2016+ hoặc Linux |
| Node.js | **22.13 trở lên** (khuyến nghị bản LTS 24) — tải tại nodejs.org |
| Phần cứng máy chủ | 2 CPU, 4 GB RAM, 50 GB đĩa trống |
| Mạng | Máy trạm truy cập được máy chủ qua cổng 8080 (hoặc cổng cấu hình) |
| Trình duyệt | Chrome, Edge, Firefox bản mới |

## 2. Cài đặt lần đầu
1. Sao chép toàn bộ thư mục `HeThongQuanTri-BQLDA-BinhQuoi` lên máy chủ (ví dụ `D:\QTDH`).
2. Chạy `scripts\cai-dat.bat` (cài 2 thư viện express, multer — cần Internet lần đầu; có thể sao chép sẵn thư mục `node_modules`).
3. (Tùy chọn) Sao chép `config.example.json` thành `config.json` và chỉnh cổng, thư mục dữ liệu…
4. Chạy `scripts\khoi-dong.bat`. Lần đầu hệ thống tự:
   - tạo CSDL `data\app.db`, cơ cấu tổ chức (Ban Giám đốc, 04 phòng), chức danh, 6 vai trò;
   - tạo tài khoản nhân sự Phòng HCTH, Giám đốc, Phụ trách kế toán theo TB 20 và QĐ 08 (03 Phó Giám đốc là tài khoản tạm, **cần cập nhật họ tên**);
   - tạo tài khoản `admin` **chưa có mật khẩu** (không ghi mật khẩu ra tệp nào). Đặt mật khẩu bằng liên kết dùng một lần, hạn 24 giờ: chạy `node server\lien-ket-admin.js http://localhost:8080` rồi mở liên kết in ra. Chưa hết hạn mà cần lại thì chạy lại lệnh (liên kết cũ bị huỷ).
5. Mở trình duyệt: `http://localhost:8080` (máy chủ) hoặc `http://<IP-máy-chủ>:8080` (máy trạm). Mở cổng 8080 trên tường lửa Windows nếu cần:
   ```powershell
   New-NetFirewallRule -DisplayName "QTDH 8080" -Direction Inbound -Protocol TCP -LocalPort 8080 -Action Allow
   ```

## 3. Thiết lập ban đầu (Quản trị hệ thống)
1. Đăng nhập `admin` → đổi mật khẩu.
2. **Quản trị → Tài khoản & Nhân sự**: cập nhật họ tên 03 Phó Giám đốc; thêm nhân sự các phòng KH-TC, QLCTXD, BT&PTQĐ (từng người hoặc **Nhập từ CSV**: cột `username, full_name, department, position, title, email, phone, gender, birth_date, employee_code`).
3. **Phòng ban**: khai báo Trưởng/Phụ trách phòng, Phó phòng, **Lãnh đạo Ban phụ trách** từng phòng (quyết định người duyệt nghỉ phép, đề xuất).
4. **Vai trò & Phân quyền**: rà soát ma trận quyền; gán vai trò Văn thư, Tổ chức – Nhân sự, Trưởng/Phó phòng cho đúng người.
5. **Cấu hình**: thông tin đơn vị, Giám đốc (người phê duyệt cao nhất), giờ làm việc, giờ sao lưu.
6. **Ngày nghỉ lễ**: bổ sung lịch nghỉ Tết Nguyên đán, Giỗ Tổ Hùng Vương, nghỉ bù theo thông báo hằng năm (hệ thống mới có sẵn 01/01, 30/4, 01/5, 02/9).
7. **Cấu hình → Thư điện tử (SMTP)**: nhập máy chủ thư, cổng, kiểu bảo mật, tài khoản, mật khẩu, địa chỉ người gửi, địa chỉ truy cập hệ thống → bấm **Gửi thư thử**. Khi chưa cấu hình, chức năng "Quên mật khẩu" và "Thông báo qua email" tự ẩn.
8. **Cấu hình → Bảo mật đăng nhập**: sau khi các quản trị viên đã tự bật xác thực 2 lớp (Thông tin cá nhân → Bảo mật), bật "bắt buộc 2FA" cho vai trò Quản trị hệ thống.
9. Gán vai trò, quyền cho các phân hệ mới: "Quản lý tài sản công" (tài sản), quyền `payroll.*` (lương — quản trị hệ thống không tự xem được), `booking.manage` (duyệt đặt xe, thiết bị), `onboarding.manage` (hội nhập); đặt địa chỉ mạng nội bộ cố định cho mã QR của Tài sản (`qr_base_url`) và Ký điện tử (`esign.base_url`).
10. Thông báo cho viên chức, người lao động: tên đăng nhập (dạng `tên + chữ cái đầu họ, đệm`, ví dụ Trần Văn An → `antv`) và **liên kết đặt mật khẩu riêng của từng người** (Quản trị → Tài khoản → chọn người → *Cấp liên kết đặt mật khẩu*; hạn 24 giờ, dùng một lần, phát tận tay, không lưu vào tệp hay nhóm chat). Nhập tài khoản từ CSV cũng trả ngay danh sách liên kết. Chỉ khi đặt `DEFAULT_PASSWORD` thì tài khoản mới dùng chung mật khẩu đó và phải đổi ở lần đăng nhập đầu.

## 4. Chạy như dịch vụ Windows (tự khởi động cùng máy chủ)
Khuyến nghị dùng NSSM (công cụ miễn phí, tải tại nssm.cc):
```powershell
nssm install QTDH "C:\Program Files\nodejs\node.exe" "D:\QTDH\server\index.js"
nssm set QTDH AppDirectory "D:\QTDH"
nssm set QTDH AppStdout "D:\QTDH\data\logs\out.log"
nssm set QTDH AppStderr "D:\QTDH\data\logs\err.log"
nssm start QTDH
```
Dừng/khởi động lại: `nssm restart QTDH`.

## 5. HTTPS (khuyến nghị; bắt buộc để cài lên điện thoại như ứng dụng)
- Chức năng "cài như ứng dụng" (PWA) chỉ hoạt động trên HTTPS hoặc ngay trên máy chủ (localhost). Truy cập bằng `http://địa-chỉ-IP` vẫn dùng được trên trình duyệt điện thoại nhưng không cài được biểu tượng.
- Cách 1: đặt sau IIS/Nginx có chứng thư số, chuyển tiếp tới `http://127.0.0.1:8080`; đặt `"trustProxy": true, "secureCookie": true` trong `config.json`.
- Cách 2: cấu hình trực tiếp `"httpsKey": "đường dẫn key.pem", "httpsCert": "đường dẫn cert.pem", "secureCookie": true`.

## 6. Cấu hình (`config.json` hoặc biến môi trường)
| Khóa | Biến môi trường | Mặc định | Ý nghĩa |
|---|---|---|---|
| `port` | `PORT` | 8080 | Cổng dịch vụ |
| `host` | `HOST` | 0.0.0.0 | Địa chỉ lắng nghe |
| `dataDir` | `DATA_DIR` | `data` | Thư mục CSDL, tệp, sao lưu |
| `sessionHours` | `SESSION_HOURS` | 12 | Thời hạn phiên (giờ, gia hạn trượt) |
| `rememberDays` | `REMEMBER_DAYS` | 14 | Thời hạn khi chọn "Ghi nhớ đăng nhập" |
| `uploadMaxMb` | `UPLOAD_MAX_MB` | 50 | Dung lượng tối đa mỗi tệp |
| `maxLoginFails` / `lockMinutes` | | 5 / 15 | Khóa tài khoản khi đăng nhập sai |
| `defaultPassword` | `DEFAULT_PASSWORD` | (trống) | Mật khẩu chung cho tài khoản mới; để trống (nên dùng) thì mỗi người nhận một liên kết đặt mật khẩu |
| `adminPassword` | `ADMIN_PASSWORD` | (ngẫu nhiên) | Mật khẩu admin lần đầu |
| `secureCookie` | `SECURE_COOKIE` | false | Bật khi chạy HTTPS |
| `disableJobs` | `DISABLE_JOBS` | false | Tắt tác vụ tự động (dùng khi chạy thử) |
| `trustProxy` | `TRUST_PROXY` | false | Bật khi chạy sau IIS/Nginx/NAT (để kiểm tra IP chấm công, giới hạn tần suất đúng) |
| | `MAIL_TRANSPORT=file` | | Chỉ dùng khi kiểm thử: ghi thư ra `<dataDir>/mail-out/*.eml` thay vì gửi |

## 6b. Máy chủ Rust (`platform-web.exe`) — CÁCH CHẠY THẬT TỪ 01/2027

Từ đợt chuyển sang Rust, hệ thống chạy **hai tiến trình**, không phải một:

| Tiến trình | Việc | Cổng |
|---|---|---|
| `platform-web.exe` (Rust) | **Phục vụ toàn bộ HTTP** cho người dùng | 8080 |
| `node server/index.js` | Worker nền: hàng đợi thư, lịch tác vụ, luồng sự kiện (SSE), bộ nhớ đệm cấu hình | 8081 (nội bộ) |

Cả hai **dùng chung một tệp CSDL** `data\app.db`. Tuyến nào Rust chưa nhận thì nó tự chuyển tiếp
sang Node — người dùng không thấy khác biệt.

### ⚠️ Tên biến môi trường của Rust KHÁC bản Node
Đây là chỗ sai hay gặp nhất. Rust **không đọc** `PORT` và `DB_PATH`:

| Cần đặt | Bản Node | **Bản Rust** |
|---|---|---|
| Tệp CSDL | `DB_PATH` | **`DATABASE_URL`** |
| Cổng lắng nghe | `PORT` | **`BIND_ADDR`** (dạng `0.0.0.0:8080`) |
| Thư mục dữ liệu | `DATA_DIR` | `DATA_DIR` (giống nhau) |
| Thư mục tệp tải lên | `UPLOAD_DIR` | `UPLOAD_DIR` (giống nhau) |
| Địa chỉ Node để chuyển tiếp | — | `PROXY_UPSTREAM` (mặc định `http://127.0.0.1:8081`) |
| Phân hệ Rust đã nhận | — | `PORTED_MODULES`, `PORTED_CORE` (**danh sách ngăn cách bằng dấu phẩy; `*` KHÔNG phải ký tự đại diện**) |

Đặt sai `DATABASE_URL` thì Rust **mở nhầm CSDL** và mọi lần đăng nhập đều hỏng, trông y như sai mật
khẩu. Đặt sai `BIND_ADDR` thì nó chiếm cổng 8080 của hệ thống đang chạy.

### Chạy như hai dịch vụ Windows
```powershell
nssm install QTDH-Rust "D:\QTDH\platform-web.exe"
nssm set QTDH-Rust AppDirectory "D:\QTDH"
nssm set QTDH-Rust AppEnvironmentExtra DATABASE_URL=D:\QTDH\data\app.db BIND_ADDR=0.0.0.0:8080 DATA_DIR=D:\QTDH\data
nssm install QTDH-Node "C:\Program Files\nodejs\node.exe" "D:\QTDH\server\index.js"
nssm set QTDH-Node AppEnvironmentExtra PORT=8081 DB_PATH=D:\QTDH\data\app.db
nssm start QTDH-Node; nssm start QTDH-Rust
```
Thứ tự: **Node trước, Rust sau** — Rust cần Node sẵn sàng để chuyển tiếp các tuyến chưa nhận.

### Kiểm tra sau khi khởi động
```powershell
(Invoke-WebRequest http://localhost:8080/health).Content
```
Trả về JSON có khóa `sqlite` nghĩa là **đang chạy bản Rust**; không có khóa đó là đang chạy Node.

## 7. Sao lưu – phục hồi
- Tự động mỗi ngày (mặc định 23:30), giữ 14 bản, tại `data\backups`. Tạo/tải/xóa/phục hồi tại **Quản trị → Sao lưu & Phục hồi**.
- **Bắt buộc** sao chép ra thiết bị khác định kỳ: `scripts\sao-luu-ra-o-ngoai.bat "\\may-chu-luu-tru\QTDH"` — đặt lịch hằng tuần bằng Task Scheduler.
- Phục hồi thủ công khi máy chủ hỏng: cài đặt lại theo mục 2, dừng dịch vụ, chép `app.db` và thư mục `uploads` của bản sao lưu vào `data\`, khởi động lại.

## 8. Cập nhật phiên bản
1. Tạo bản sao lưu thủ công.
2. Dừng dịch vụ; chép đè mã nguồn mới (giữ nguyên thư mục `data` và `config.json`).
3. Chạy `scripts\cai-dat.bat`, khởi động lại. Thay đổi CSDL được áp dụng tự động (migration theo phiên bản).
4. Nếu bản mới có `platform-web.exe`: dừng **cả hai** dịch vụ, chép đè tệp exe, khởi động lại theo thứ
   tự Node trước — Rust sau (mục 6b). Chỉ chép đè exe khi dịch vụ đã dừng hẳn, nếu không Windows báo
   "Access is denied".

## 9. An toàn thông tin — danh mục kiểm tra
- [ ] Đã đặt mật khẩu `admin`. Máy cài từ bản cũ: không còn `data\MAT-KHAU-ADMIN-LAN-DAU.txt` (hệ thống tự xóa khi mật khẩu trong tệp đã hết hiệu lực; tệp đã bị sửa thì tự xóa bằng tay).
- [ ] Chỉ mở cổng dịch vụ trong mạng nội bộ / VPN; dùng HTTPS nếu ra Internet.
- [ ] Thư mục `data` và các bản sao lưu chỉ tài khoản chạy dịch vụ và quản trị viên được truy cập — CSDL chứa khóa xác thực 2 lớp, mật khẩu SMTP và số liệu lương.
- [ ] Quản trị viên đã bật xác thực 2 lớp; xem **Quản trị → Lịch sử đăng nhập** hằng tháng.
- [ ] Sao lưu ra thiết bị khác hằng tuần; thử phục hồi định kỳ 6 tháng/lần.
- [ ] Rà soát tài khoản nghỉ việc (vô hiệu hóa), phiên đăng nhập lạ, nhật ký hoạt động hằng tháng.

## 10. Xử lý sự cố thường gặp
| Hiện tượng | Cách xử lý |
|---|---|
| `EADDRINUSE` khi khởi động | Cổng đang bị chiếm: đổi `port` hoặc dừng tiến trình cũ (`Get-NetTCPConnection -LocalPort 8080`) |
| Báo cần Node ≥ 22.13 / lỗi `node:sqlite` | Cài Node.js bản mới |
| Người dùng quên mật khẩu | Quản trị → Tài khoản → ⋯ → Đặt lại mật khẩu (hiện mật khẩu tạm một lần) |
| Tài khoản bị tạm khóa | Chờ 15 phút hoặc Quản trị → ⋯ → Mở khóa đăng nhập |
| Không nhận thông báo tức thời | Kiểm tra proxy không chặn `/api/events` (tắt buffering), tải lại trang |
| Tiếng Việt lỗi trong cửa sổ dòng lệnh | Đã đặt `chcp 65001` trong script; xem nhật ký trong `data\logs` |
| Trình duyệt báo "Không kết nối được máy chủ" | Tiến trình máy chủ đã dừng. Bản chính thức: `nssm restart QTDH`. Bản dùng thử: chạy `scripts\chay-ban-dung-thu-nen.bat` |

## 11. Bản dùng thử (chỉ trên máy cài đặt)
- Dữ liệu riêng ở `data-demo`, chỉ mở tại `http://localhost:8080` trên chính máy đó (không mở ra mạng nội bộ vì tài khoản quản trị dùng thử có mật khẩu yếu).
- `scripts\chay-ban-dung-thu-nen.bat`: chạy nền, không mở cửa sổ; máy chủ dừng vì bất kỳ lý do gì thì tự khởi động lại sau 5 giây (dừng liên tiếp thì giãn dần, tối đa 5 phút).
- Giờ khởi động, giờ dừng và mã thoát ghi tại `data-demo\logs\giam-sat.log`; lỗi của máy chủ ghi tại `data-demo\logs\demo-err.log`.
- Dừng hẳn: `powershell -ExecutionPolicy Bypass -File scripts\dung-ban-dung-thu.ps1`.
- Sau khi khởi động lại máy tính, chạy lại `chay-ban-dung-thu-nen.bat`.
- `scripts\chay-ban-dung-thu.bat` (bản cũ) chạy trong cửa sổ dòng lệnh, đóng cửa sổ là dừng.
