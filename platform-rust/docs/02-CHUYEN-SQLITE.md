# Chuyển lớp CSDL Rust sang SQLite CHUNG với Node (Lane A) — 09/12/2026

> Theo quyết định `01-BAN-GIAO-TU-NODE-DOT3.md` §3.3. Đây KHÔNG chỉ là đổi driver sqlx; mà là **neo lại
> toàn bộ SQL theo đúng lược đồ Node**, vì Rust dùng chung tệp `data/app.db` và **đọc/ghi bảng của Node**.

## Phát hiện then chốt (từ `server/core/schema.js` + `server/config.js`)
- **Tệp CSDL:** `<repo>/data/app.db` (biến `DATA_DIR`/`DB_FILE`). Hiện CHƯA tồn tại (Node chưa chạy).
- **Node sở hữu lược đồ.** Bảng lõi (tên + cột đúng như Node):
  - `users(id INTEGER PK AUTOINCREMENT, username UNIQUE NOCASE, password_hash, full_name NOT NULL, email,
    …, department_id, position_id, is_manager INTEGER, status 'active|disabled', must_change_password INTEGER,
    failed_logins, locked_until, manager_id, totp_secret, account_type 'staff|guest|service', deleted_at …)`
  - `roles(id, code UNIQUE, name, is_system, created_at)` · `permissions(code PK, module, name, …)`
  - `role_permissions(role_id, perm_code)` — **cột `perm_code`** (không phải permission_code)
  - `user_roles(user_id, role_id)` · `sessions(id TEXT PK, user_id, created_at, expires_at, last_seen_at, ip,
    user_agent, remember)` · `departments(…, head_user_id, deputy_user_id, leader_user_id, deleted_at)` ·
    `positions` · `user_groups/_members/_roles` · `files` · `comments` · `audit_logs` · `notifications`.
- Mỗi **module** (news/tasks/requests/meetings…) cũng có bảng của Node ở `server/modules/<m>/`. ⇒ phần
  đã port (news/tasks/requests) đang dùng bảng PG **tự chế** → phải **neo lại theo bảng Node** mới khớp
  `tests/contract` (vốn so với đầu ra Node).

## 3 vướng kỹ thuật khi đổi PG → SQLite (bắt buộc xử lý)
1. **Mảng:** PG `= ANY($2)` + `.bind(Vec<i64>)` **KHÔNG biên dịch** trên sqlx-SQLite (SQLite không có kiểu
   mảng). → Thay bằng `IN (?,?,…)` dựng động theo số phần tử (hoặc `json_each`). Có ở `scope.rs`,
   news/tasks/requests.
2. **Placeholder & hàm:** `$1,$2…` → `?`; `to_char(ts,…)` → lưu/đọc chuỗi thời gian kiểu Node (TEXT);
   `ON CONFLICT` SQLite OK nhưng cú pháp cột khác; `BIGSERIAL/TIMESTAMPTZ` → `INTEGER/TEXT`.
3. **Kiểu số:** SQLite INTEGER = 64-bit ⇒ decode **`i64`** (quirk "int4→i32" của PG **biến mất**). `count(*)`→i64.
4. **Tương thích phiên với Node:** cùng cookie `qtdh_sid`; Node `sessions.id` là **TEXT** (chính giá trị id).
   Rust phải tạo/đọc phiên theo cách Node đọc được (kiểm `server/core/` cách Node sinh & tra id phiên trước
   khi viết `create_session`/`lookup_session`). **Hoãn** rehash Argon2id + mã hóa TOTP đến mốc cắt (giữ
   scrypt của Node để Node vẫn đăng nhập được).

## Nguyên tắc sở hữu lược đồ
- Rust **KHÔNG tạo/di trú bảng lõi & bảng module của Node** (Node sở hữu; Node chạy migration của nó).
- Rust chỉ tạo **bảng `rs_*`** (phần mở rộng riêng) qua migration của Rust.
- Để Rust chạy/kiểm **độc lập** khi chưa có Node: cung cấp 1 migration `0001_node_core.sql` **sao đúng**
  lược đồ Node (gộp cột cuối vào `CREATE TABLE IF NOT EXISTS`, KHÔNG dùng `ALTER` để idempotent). Khi Node
  đã tạo bảng → `IF NOT EXISTS` bỏ qua (Node thắng). Đây là bộ khởi tạo dự phòng, không phải nguồn sự thật.

## Kế hoạch chunk (mỗi chunk build được, kiểm được)
- **A1 — Plumbing + core migration:** Cargo `sqlite` (+ `libsqlite3-sys` bundled, gcc MinGW build được);
  `db.rs` → `SqlitePool` (WAL, `busy_timeout=5000`, `PRAGMA foreign_keys=ON`, create-if-missing); `config`
  DATABASE_URL → `sqlite://…/data/app.db`; `lib.rs` đổi alias pool; `migrate.rs` chạy `0001_node_core.sql`.
  **Tạm vô hiệu hóa module** (news/tasks/requests) trong `main.rs` để core biên dịch (chúng còn SQL PG).
- **A2 — Core SQL theo lược đồ Node:** viết lại `seed.rs` (roles/permissions/role_permissions perm_code),
  `bootstrap.rs` (ensure_admin — users.full_name NOT NULL, status), `auth.rs` (login/session theo bảng Node,
  tương thích cookie), `rbac.rs` (load_user join Node), `scope.rs` (mảng→IN, đọc departments Node). **Mốc
  kiểm:** gateway KHỞI ĐỘNG trên `data/app.db`, đăng nhập được với user của Node, route chưa port proxy.
- **A3 — Cầu nối sự kiện Rust→Node** (tuyến nội bộ 127.0.0.1 để Rust phát `ctx.events.emit`).
- **A4 — Neo lại module** (news → tasks → requests): đọc `server/modules/<m>/`, viết lại service theo bảng
  Node (dialect SQLite), chạy `tests/contract/<m>` 100% qua cổng → thêm vào `PORTED_MODULES`.

> Lane B (Claude-terminal) port **meetings** nên đọc `server/modules/meetings/` và viết **dialect SQLite**
> ngay từ đầu (đã dặn trong brief) — khi A2 xong sẽ cắm vào nền chung.
