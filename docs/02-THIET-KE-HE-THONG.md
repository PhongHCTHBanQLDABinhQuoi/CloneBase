# GIAI ĐOẠN 2 — THIẾT KẾ HỆ THỐNG

**Hệ thống Quản trị – Điều hành nội bộ · Ban QLDA ĐTXD phường Bình Quới**
Phiên bản thiết kế 1.0 · tháng 12/2026

Tài liệu mô tả kiến trúc phần mềm độc lập thay thế các phân hệ Base.vn đơn vị đang dùng (Account, Wework, Request, Workflow, Timeoff, HRM, Inside, Square) và bổ sung phân hệ đặc thù cơ quan nhà nước (Văn bản – văn thư, Lịch họp – lịch công tác, Đánh giá xếp loại theo QĐ 09/QĐ-BQLDA-HCTH). Hệ thống được viết mới hoàn toàn, không dùng mã nguồn, thương hiệu, dữ liệu của Base.vn.

---

## 1. Kiến trúc tổng thể

```
 Trình duyệt (máy trạm trong mạng LAN / VPN)
 ┌──────────────────────────────────────────────────┐
 │  Giao diện SPA (HTML + JS ES Modules, không build) │
 │  core: app.js · ui.js · api.js · store.js          │
 │  modules: admin · tasks · requests · workflow …    │
 └───────────────┬───────────────────▲──────────────┘
                 │ HTTPS/HTTP JSON    │ SSE (thông báo tức thời)
 ┌───────────────▼───────────────────┴──────────────┐
 │  Máy chủ ứng dụng Node.js (Express 5)              │
 │  ┌─────────── LÕI (server/core) ───────────────┐  │
 │  │ auth · rbac · audit · notify(SSE) · files    │  │
 │  │ comments · entities · calendar · settings    │  │
 │  │ scheduler · backup · module loader           │  │
 │  └──────────────────────────────────────────────┘  │
 │  ┌──────── MODULE NGHIỆP VỤ (server/modules) ───┐  │
 │  │ admin · tasks · requests · workflow · timeoff │  │
 │  │ hrm · docs · meetings · news · drive · kpi    │  │
 │  └──────────────────────────────────────────────┘  │
 └───────────────┬──────────────────────────────────┘
                 │
 ┌───────────────▼──────────────┐   ┌─────────────────────────┐
 │ CSDL SQLite (data/app.db,WAL)│   │ Tệp: data/uploads/YYYY/MM│
 └──────────────────────────────┘   └─────────────────────────┘
                 │ sao lưu hằng ngày (VACUUM INTO + sao chép tệp)
           data/backups/backup-YYYYMMDD-HHMMSS-*/
```

| Lớp | Công nghệ | Lý do lựa chọn |
|---|---|---|
| Frontend | HTML/CSS/JavaScript ES Modules, không cần công cụ build | Cài đặt đơn giản trên máy chủ cơ quan, không phụ thuộc Internet; dễ bảo trì |
| Backend | Node.js 22.13+ (khuyến nghị 24 LTS), Express 5 | Phổ biến, ổn định, chạy tốt trên Windows/Linux |
| CSDL | SQLite tích hợp sẵn trong Node.js (`node:sqlite`), chế độ WAL | Không cần cài máy chủ CSDL; đủ cho 30–200 người dùng đồng thời; một tệp duy nhất dễ sao lưu. Lược đồ viết theo SQL chuẩn để chuyển sang PostgreSQL khi mở rộng |
| Tệp | Lưu đĩa theo năm/tháng, siêu dữ liệu + SHA-256 trong CSDL | Toàn vẹn, truy vết |
| Thời gian thực | Server-Sent Events | Đơn giản, không cần thư viện WebSocket |
| Thư viện ngoài | Chỉ `express`, `multer` | Giảm rủi ro chuỗi cung ứng, dễ cập nhật |

### 1.1. Cơ chế module hóa (khả năng mở rộng)
- Mỗi phân hệ là một thư mục `server/modules/<id>/index.js` + `public/js/modules/<id>.js`, tự khai báo: mục menu, quyền, quyền mặc định theo vai trò, migration CSDL, dữ liệu mẫu, API, tác vụ định kỳ, khối Tổng quan, tìm kiếm.
- Bộ nạp (`server/core/modules.js`) tự phát hiện, chạy migration theo phiên bản (bảng `schema_migrations`), đồng bộ quyền, gắn API tại `/api/<id>`. **Thêm phân hệ mới không phải sửa mã lõi.**
- Liên kết giữa phân hệ qua `ctx.modules` (ví dụ KPI gọi `tasks.statsForUser`, `timeoff.leaveSummary`, `meetings.attendanceViolations`) và qua `ctx.tasksService.create` (văn bản đến, cuộc họp, quy trình đều giao việc vào phân hệ Công việc).

## 2. Thiết kế cơ sở dữ liệu

### 2.1. Nhóm bảng lõi
| Bảng | Nội dung | Quan hệ chính |
|---|---|---|
| `departments` | Phòng ban dạng cây: tên, mã, loại (board/department/team), trưởng/phó phòng, **lãnh đạo Ban phụ trách** | `parent_id → departments`, `head_user_id/deputy_user_id/leader_user_id → users` |
| `positions` | Chức danh: cấp bậc, nhóm đánh giá (leader/professional/support) | |
| `users` | Tài khoản + nhân sự cơ bản: phòng, chức danh, là quản lý, nhóm đánh giá (Mẫu 1A/1B), trạng thái, khóa đăng nhập | `department_id`, `position_id` |
| `roles`, `permissions`, `role_permissions`, `user_roles` | Phân quyền theo vai trò (RBAC) | n–n |
| `sessions` | Phiên đăng nhập (lưu **băm SHA-256** của mã phiên) | `user_id` |
| `settings` | Cấu hình khóa/giá trị | |
| `audit_logs` | Nhật ký hoạt động: ai, làm gì, đối tượng nào, lúc nào, IP | `user_id` |
| `notifications` | Thông báo trong hệ thống | `user_id`, `actor_id` |
| `files` | Tệp: tên gốc, đường dẫn lưu, MIME, dung lượng, SHA-256, thực thể sở hữu | `entity/entity_id` (đa hình) |
| `comments` | Bình luận/trao đổi chung cho mọi thực thể | `entity/entity_id` |
| `holidays` | Ngày nghỉ lễ, nghỉ bù | |
| `schema_migrations` | Phiên bản lược đồ theo module | |

### 2.2. Nhóm bảng nghiệp vụ (tiền tố theo module)
| Module | Bảng chính |
|---|---|
| Công việc | `task_projects`, `task_project_members`, `task_sections`, `tasks` (cha–con qua `parent_id`; nguồn qua `source_type/source_id`), `task_participants` (phối hợp/theo dõi), `task_checklist`, `task_history`, `task_extensions` |
| Đề xuất | `req_types` (biểu mẫu & luồng duyệt dạng JSON), `req_requests`, các bước duyệt, người theo dõi |
| Quy trình | mẫu quy trình, bước, phiếu, lịch sử chuyển bước |
| Nghỉ phép | loại nghỉ, đơn, quỹ phép năm |
| Hồ sơ nhân sự | hồ sơ mở rộng (1–1 với `users`), hợp đồng, quá trình công tác, diễn biến lương, khen thưởng – kỷ luật, đào tạo |
| Văn bản | văn bản đến (sổ, số đến, chỉ đạo, phân công), văn bản đi (luồng ký, cấp số), dãy số |
| Lịch họp | phòng họp, cuộc họp/sự kiện, thành phần & điểm danh, kết luận |
| Bảng tin | chuyên mục, bài viết, lượt đọc, lượt thích |
| Tài liệu | thư mục, tệp (liên kết `files`), chia sẻ, phiên bản |
| Đánh giá KPI | kỳ đánh giá, phiếu, sổ vi phạm, kiến nghị, đánh giá đồng nghiệp |

Sơ đồ quan hệ cốt lõi:
```
departments 1─n users n─n roles n─n permissions
users 1─n tasks(assignee) ─n task_participants
tasks n─1 task_projects ─n task_sections
tasks ←(source)─ doc_incoming / meetings / workflow jobs / requests
users 1─n leave requests ─→ KPI (ngày làm việc thực tế)
users 1─n meeting participants ─→ KPI (vi phạm hội họp)
tasks ─→ KPI (số lượng / tiến độ / chất lượng)
mọi thực thể 1─n comments, files, audit_logs, notifications
```

### 2.3. Quy ước dữ liệu
- Thời gian lưu giờ địa phương `YYYY-MM-DD HH:MM:SS` (máy chủ đặt múi giờ UTC+7).
- Xóa mềm (`deleted_at`) cho dữ liệu nghiệp vụ; không xóa cứng lịch sử.
- Mọi truy vấn dùng tham số hóa (chống SQL injection).

## 3. API
- REST JSON dưới `/api`. Lõi: `/api/auth/*`, `/api/me/*`, `/api/directory/*`, `/api/notifications/*`, `/api/files/*`, `/api/comments/*`, `/api/search`, `/api/home/summary`, `/api/events` (SSE).
- Mỗi module: `/api/<id>/...` (ví dụ `/api/tasks`, `/api/tasks/:id/submit`, `/api/tasks/report`).
- Lỗi trả `{ error, details }` với mã HTTP chuẩn (400, 401, 403, 404, 409, 413, 423, 500).
- Danh sách xuất Excel bằng tham số `format=csv` (UTF-8 BOM).

## 4. Xác thực và an toàn thông tin
| Nội dung | Giải pháp |
|---|---|
| Mật khẩu | Băm `scrypt` (N=16384) + muối ngẫu nhiên; chính sách ≥ 8 ký tự gồm chữ và số; **bắt buộc đổi ở lần đăng nhập đầu** và sau khi quản trị đặt lại |
| Chống dò mật khẩu | Sai 5 lần → khóa 15 phút (cấu hình được); ghi nhật ký đăng nhập thất bại |
| Phiên | Mã 256-bit ngẫu nhiên trong cookie `HttpOnly; SameSite=Lax` (bật `Secure` khi dùng HTTPS); CSDL chỉ lưu băm; hết hạn trượt 12 giờ (ghi nhớ: 14 ngày); quản trị thu hồi được phiên |
| CSRF | Yêu cầu thay đổi dữ liệu phải có header `X-Requested-With` + cookie SameSite |
| XSS | Giao diện thoát ký tự mọi dữ liệu (`html\`\``); CSP chặn script nội tuyến; nội dung người dùng là văn bản thuần |
| Tệp tải lên | Chặn đuôi thực thi (.exe, .bat, .js, .html, .svg…); tải xuống kiểm quyền theo thực thể; `nosniff` + CSP sandbox |
| Phân quyền | Kiểm tra ở máy chủ cho từng API; phạm vi dữ liệu theo vai trò + phòng ban quản lý |
| Truy vết | Nhật ký hoạt động cho mọi thao tác thay đổi, xuất CSV |
| Tiêu đề bảo mật | `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, CSP |

## 5. Phân quyền
### 5.1. Vai trò hệ thống
| Vai trò | Mã | Phạm vi mặc định |
|---|---|---|
| Quản trị hệ thống | `admin` | Toàn quyền (`*`) |
| Ban Giám đốc | `director` | Xem toàn bộ, phê duyệt, chỉ đạo văn bản, duyệt đánh giá |
| Trưởng/Phó phòng | `manager` | Quản lý dữ liệu, nhân sự, công việc của phòng phụ trách |
| Tổ chức – Nhân sự | `hr` | Hồ sơ nhân sự, nghỉ phép, đánh giá xếp loại, tài khoản |
| Văn thư | `clerk` | Vào sổ văn bản đến, cấp số, phát hành văn bản đi |
| Viên chức – Người lao động | `staff` | Sử dụng cơ bản |

Một người có thể mang nhiều vai trò; quyền cộng dồn. Ma trận quyền chỉnh trực tiếp tại *Quản trị hệ thống → Vai trò & Phân quyền*.

### 5.2. Phạm vi dữ liệu
- Người dùng thấy dữ liệu mình tạo/được giao/tham gia/theo dõi.
- Trưởng phòng, phó phòng, lãnh đạo Ban phụ trách (khai báo ở Phòng ban) thấy dữ liệu của phòng mình và phòng trực thuộc.
- Quyền `*.view_all` mở rộng toàn cơ quan.
- Người phê duyệt xác định tự động theo cơ cấu: trưởng phòng → lãnh đạo Ban phụ trách → Giám đốc (thiết lập ở Phòng ban + Cấu hình).

## 6. Quản lý tệp tin
Tải lên qua `/api/files` (tối đa 50 MB/tệp, 20 tệp/lần — cấu hình), lưu `data/uploads/YYYY/MM/<mã ngẫu nhiên>`; gắn vào thực thể (công việc, đề xuất, văn bản…) → quyền tải xuống theo quyền xem thực thể. Tệp tải lên nhưng không gắn quá 2 ngày tự dọn.

## 7. Thông báo
- Trong hệ thống: chuông thông báo, đẩy tức thời qua SSE, hộp thông báo nổi; trang tất cả thông báo.
- Sự kiện: giao việc, thay đổi, đến hạn (24 giờ trước), quá hạn (08:00 ngày làm việc), trình duyệt, duyệt/từ chối/trả lại, bình luận, nhắc tên `@tendangnhap`, lịch họp sắp diễn ra, hợp đồng sắp hết hạn…
- Mở rộng GĐ2: thư điện tử công vụ, Zalo OA (thêm kênh trong `notify.send`).

## 8. Nhật ký hoạt động
Bảng `audit_logs` ghi: thời gian, người thực hiện, hành động (`task.create`, `user.reset_password`…), đối tượng, tóm tắt, dữ liệu thay đổi (JSON), IP. Xem/lọc/xuất CSV tại *Quản trị → Nhật ký hoạt động* (quyền `admin.audit.view`).

## 9. Tự động hóa
Bộ lập lịch trong tiến trình (`server/core/scheduler.js`), tác vụ chạy hằng ngày được đánh dấu trong CSDL để không chạy trùng khi khởi động lại:
| Tác vụ | Lịch |
|---|---|
| Nhắc công việc sắp đến hạn | mỗi 30 phút |
| Cảnh báo công việc quá hạn | 08:00 ngày làm việc |
| Nhắc đề xuất/văn bản/phiếu quy trình tồn đọng | hằng ngày |
| Nhắc họp trước 30 phút | mỗi 5 phút |
| Nhắc hợp đồng hết hạn, nâng lương | hằng ngày |
| Nhắc mốc đánh giá xếp loại | hằng ngày |
| Sao lưu tự động | 23:30 (cấu hình) |
| Dọn phiên hết hạn, tệp mồ côi | hằng giờ / 02:30 |

## 10. Sao lưu và phục hồi
- **Sao lưu**: `VACUUM INTO` tạo ảnh chụp nhất quán của CSDL khi hệ thống đang chạy + sao chép toàn bộ tệp đính kèm → `data/backups/backup-<thời điểm>-<loại>/`. Tự động hằng ngày, giữ 14 bản (cấu hình); tạo thủ công bất kỳ lúc nào; tải tệp CSDL về máy.
- **Phục hồi**: chỉ Quản trị hệ thống; bắt buộc gõ xác nhận; hệ thống **tự sao lưu trạng thái hiện tại trước khi phục hồi**; người dùng đang mở được yêu cầu tải lại.
- **Khuyến nghị 3-2-1**: sao chép thư mục `data/backups` sang ổ mạng/ổ cứng ngoài hằng tuần (dùng `scripts/sao-luu-ra-o-ngoai.bat` + Task Scheduler của Windows).

## 11. Triển khai
- Một máy chủ Windows/Linux trong mạng nội bộ (2 vCPU, 4 GB RAM, 50 GB đĩa là đủ cho vài năm).
- Chạy như dịch vụ Windows (NSSM / pm2) để tự khởi động; truy cập `http://<IP-máy-chủ>:8080`.
- Khuyến nghị đặt sau reverse proxy có HTTPS (IIS/Nginx) hoặc cấu hình `httpsKey/httpsCert` trực tiếp, bật `secureCookie`.
- Chi tiết: `docs/04-HUONG-DAN-CAI-DAT-VAN-HANH.md`.

## 12. Lộ trình mở rộng
| Giai đoạn | Nội dung |
|---|---|
| GĐ1 (đã xây dựng) | Lõi + 11 phân hệ: Quản trị, Công việc, Đề xuất, Quy trình, Nghỉ phép – Công tác, Hồ sơ nhân sự, Văn bản, Lịch họp, Bảng tin, Tài liệu, Đánh giá xếp loại |
| GĐ2 | Tin nhắn nội bộ; chấm công tích hợp máy chấm công; tài sản công; tiếp công dân & đơn thư KN-TC; quản lý dự án ĐTXD (kế hoạch vốn, giải ngân, hợp đồng, nhà thầu); thông báo qua email/Zalo; xác thực 2 lớp |
| GĐ3 | Lương; tuyển dụng; hồ sơ bồi thường GPMB; kho lưu trữ; ký số (MISA eSign); OKR; đào tạo; ứng dụng di động; chuyển CSDL sang PostgreSQL khi quy mô lớn |

Bảng kiểm kê chi tiết đến cấp chức năng con: `docs/01-KHAO-SAT-PHAN-TICH.md` và `docs/01-BANG-KIEM-KE-CHUC-NANG.csv`.
