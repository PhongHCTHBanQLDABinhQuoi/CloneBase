# Đặc tả thiết kế: Cổng ứng dụng & Không gian cá nhân (Lark Workplace / Portal)

> **Phân hệ:** `portal` (Cổng nhân viên `/me` & Bảng điều phối ứng dụng) · **Đích triển khai:** `platform-rust` (`mod-portal`)  
> **Trạng thái đối chiếu:** Kế thừa hợp đồng `portal(ctx, user)` và `summary(ctx, user)` trong `03-QUY-UOC-PHAT-TRIEN.md` §2.1 (mỗi phân hệ trả về khối tóm tắt cá nhân; phân hệ nhạy cảm như lương chỉ trả liên kết).  
> **Ranh giới bảo mật:** Portal chỉ hiển thị dữ liệu của **chính người dùng đang đăng nhập** (`req.user.id`), tuân thủ nghiêm ngặt danh sách module được phép của tài khoản khách (`GUEST_BLOCKED_MODULES`), và tuyệt đối không kéo số liệu lương, CCCD hay hồ sơ tiếp dân ra khối tổng hợp.

---

## 1. Bối cảnh & Mục tiêu nâng cấp

Trong CloneBase hiện tại, người dùng có trang Tổng quan (`summary`) và Cổng nhân viên (`/me`) gồm các khối thông tin cá nhân thu thập từ các phân hệ. Tuy nhiên, khi hệ thống mở rộng đủ 29 phân hệ, thanh menu trái dài sẽ gây khó tìm kiếm khi thao tác hằng ngày.

Theo cảm hứng **Lark Workplace + My Portal**, phân hệ `portal` bản Rust nâng cấp theo 3 trụ cột:
1. **Workplace App Launcher (Kho ứng dụng theo vai trò):** Phân nhóm 29 phân hệ theo nghiệp vụ Ban QLDA (*Công việc & Điều hành*, *Hành chính – Văn thư*, *Tài sản – Dự án*, *Nhân sự & Tự phục vụ*), hỗ trợ **ghim ứng dụng hay dùng** và chỉ hiện ứng dụng mà người dùng có quyền truy cập.
2. **Trung tâm "Cần bạn xử lý" hợp nhất (Action Hub):** Gom 4 đầu việc khẩn của cá nhân (Đề xuất chờ duyệt/ủy quyền, Công việc quá hạn/hôm nay, Cuộc họp sắp diễn ra, Kết quả then chốt cần check-in) kèm nút mở nhanh hoặc xử lý tại chỗ.
3. **Tùy biến bố cục khối (`portal(ctx, user)`) & Bảng tin ghim:** Người dùng được bật/tắt, kéo thả sắp xếp các widget trên trang chủ cá nhân và chuyển nhanh bằng bảng lệnh (`Ctrl+K` / Global Search).

---

## 2. Điểm "Cảm hứng Lark" (Lark Workplace)

| Cơ chế Lark Workplace | Áp dụng cho Ban QLDA (`CloneBase`) |
|---|---|
| **App Directory + Pinned Apps** | Thanh/Lưới **"Ứng dụng của tôi"** phân theo 4 nhóm rõ ràng, cho phép ghim tối đa 8 phân hệ thường dùng nhất lên đầu trang Workplace; tự ẩn các phân hệ bị khóa theo vai trò (`rbac` / `is_guest`). |
| **Action-first Personal Feed** | Khối đầu trang hiển thị đếm ngược hành động thực sự cần xử lý (huy hiệu đỏ/vàng cho việc quá hạn hoặc đề xuất sắp hết SLA), tách biệt với số liệu tham khảo (`kind: 'info'`). |
| **Command Palette (`Ctrl+K`)** | Ô tìm kiếm toàn cục hợp nhất kết quả từ trait `Module::search(ctx, user, q)` across non-PII modules + lối tắt mở nhanh ứng dụng ("Tạo đề xuất", "Đặt phòng họp", "Mở Bảng gói thầu"). |
| **Customizable Bento Widgets** | Các khối `portal(ctx, user)` hiển thị dạng lưới 2–3 cột sạch sẽ (Swiss Bento); người dùng có thể ẩn/hiện hoặc ghim lại thứ tự từng khối mà không ảnh hưởng người khác. |
| **Sensitive-Data Link-only Rule** | Giữ nguyên kỷ luật bảo mật của CloneBase: khối liên quan đến Lương hay Hồ sơ nhân sự trên Portal **chỉ hiển thị nút liên kết mở phân hệ**, không hiển thị con số thu nhập hay dữ liệu nhạy cảm ngay trên dashboard. |

---

## 3. Luồng nghiệp vụ chi tiết

```mermaid
flowchart TD
    REQ["Người dùng mở /me hoặc /workplace"] --> AUTH["Xác thực phiên & Lấy danh sách module được phép"]
    AUTH --> PAR["Gọi song song Module::portal(ctx, user) với timeout/error-isolation"]
    PAR -->|Khối thành công| RENDER["Lọc theo cấu hình ghim/ẩn cá nhân (rs_portal_prefs)"]
    PAR -->|Khối lỗi / timeout| FALLBACK["Hiển thị thẻ 'Không tải được khối' (không sập cả trang)"]
    RENDER --> SENS["Kiểm tra cờ sensitive: chỉ trả link nếu là module nhạy cảm"]
    SENS --> UI["Hiển thị Action Hub + App Launcher + Bento Blocks + Tin ghim Bảng tin"]
```

### Quy tắc cô lập lỗi & hiệu năng
- **Fault isolation per block:** Một phân hệ chậm hoặc lỗi không bao giờ làm hỏng trang chủ Workplace; khối đó chỉ hiện trạng thái `"Tạm thời không tải được"` và nút thử lại.
- **Song song hóa trong Rust (`tokio::join!` / `JoinSet`):** Toàn bộ các hàm `portal()` và `summary()` của các module đang bật chạy đồng thời với giới hạn thời gian (ví dụ 800ms/khối).

---

## 4. Trường dữ liệu đề xuất

> Đặt trong bảng tiền tố `rs_` vì chỉ lưu tùy chọn giao diện cá nhân và lối tắt ứng dụng.

### 4.1. Tùy biến Workplace cá nhân (`rs_portal_user_prefs`)

| Cột | Kiểu (SQLite / PG) | Ràng buộc | Mô tả |
|---|---|---|---|
| `user_id` | `INTEGER` / `BIGINT` | `PK` | ID người dùng |
| `pinned_apps_json` | `TEXT` / `JSONB` | `NOT NULL DEFAULT '[]'` | Danh sách `module_id` đã ghim lên đầu Workplace |
| `hidden_blocks_json` | `TEXT` / `JSONB` | `NOT NULL DEFAULT '[]'` | Danh sách `block_key` người dùng chọn ẩn |
| `block_order_json` | `TEXT` / `JSONB` | `NOT NULL DEFAULT '[]'` | Thứ tự sắp xếp các khối Bento |
| `compact_mode` | `INTEGER` / `BOOLEAN` | `NOT NULL DEFAULT 0` | Chế độ hiển thị mật độ cao |
| `updated_at` | `TEXT` / `TIMESTAMPTZ` | `NOT NULL` | Thời điểm lưu tùy biến |

### 4.2. Lối tắt thao tác nhanh theo đơn vị (`rs_portal_quick_links`)

| Cột | Kiểu (SQLite / PG) | Ràng buộc | Mô tả |
|---|---|---|---|
| `id` | `INTEGER` / `BIGINT` | `PK AUTOINCREMENT` | ID lối tắt |
| `title` | `TEXT` | `NOT NULL` | Tên lối tắt (vd: "Nộp phiếu trình", "Sổ văn bản đến") |
| `target_path` | `TEXT` | `NOT NULL` | Đường dẫn nội bộ SPA (bắt đầu bằng `/`) |
| `module_id` | `TEXT` | `NOT NULL` | Module nguồn để tự ẩn khi user không có quyền module đó |
| `icon_name` | `TEXT` | `NOT NULL` | Tên icon SVG chuẩn trong DESIGN.md |
| `required_perm` | `TEXT` | `NULL` | Quyền cần có để hiển thị (tùy chọn) |
| `sort_order` | `INTEGER` | `NOT NULL DEFAULT 0` | Thứ tự hiển thị |

---

## 5. API đề xuất

| Method | Đường dẫn | Quyền kiểm tra | Mục đích |
|---|---|---|---|
| `GET` | `/api/portal/workplace` | Đăng nhập | Trả về cấu trúc hợp nhất: `action_cards` (việc cần xử lý), `apps` (các module được phép kèm ghim), `blocks` (kết quả `portal()` cô lập lỗi), và `announcements` (tin ghim mới nhất từ `news`). |
| `PUT` | `/api/portal/prefs` | Đăng nhập (chỉ sửa cho `req.user.id`) | Lưu danh sách `pinned_apps`, `hidden_blocks`, `block_order`. |
| `GET` | `/api/portal/search?q=` | Đăng nhập + lọc theo `Module::search` từng module được phép | Tìm kiếm toàn cục cho Command Palette (`Ctrl+K`), giới hạn mỗi module tối đa 5 kết quả, không trả dữ liệu từ module bị chặn với `is_guest` hay module PII không có quyền. |
| `GET` / `POST` / `DELETE` | `/api/portal/quick-links` | Đăng nhập (xem, lọc theo quyền); Quản trị portal (thêm/xóa lối tắt chung) | Quản lý danh mục lối tắt thao tác nhanh cấp cơ quan. |

---

## 6. Ràng buộc bảo mật & Lưu ý triển khai Rust

1. **Tôn trọng `Module::search` & `Module::portal` per-user:** Portal chỉ đóng vai trò bộ tổng hợp; từng module tự kiểm tra quyền per-object của `user` bên trong `portal()` và `search()` — không truy vấn thẳng bảng của module khác bằng quyền admin.
2. **Bảo vệ tài khoản khách (`is_guest`):** Áp dụng bộ lọc `GUEST_BLOCKED_MODULES` trước khi gọi `portal()` / `search()` và trước khi trả danh mục `apps`.
3. **Chống Open Redirect trên Quick Links:** Kiểm tra `target_path` chỉ chấp nhận đường dẫn tương đối nội bộ (`/tasks`, `/requests/...`), từ chối URL ngoài hoặc schema `javascript:`.
4. **Dữ liệu nhạy cảm chỉ trả liên kết:** Các khối thuộc nhóm lương/tài chính cá nhân chỉ trả `{ title, link, items: [{ label: "Mở phân hệ", value: "Xem chi tiết" }] }` theo đúng chuẩn `03-QUY-UOC-PHAT-TRIEN.md`.
