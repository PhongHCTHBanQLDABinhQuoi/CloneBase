# Phối hợp 3 bên làm song song — CloneBase (09/12/2026)

Ba bên cùng làm một lúc: **Antigravity**, **Claude (terminal)**, và **AI chính** (phiên đang nắm
nền). File này là luật chơi chung để **không đụng nhau**. Mỗi bên đọc brief riêng của mình trong
thư mục này.

## Phân công

| Bên | Track | Nhánh git | Đụng core? |
|---|---|---|---|
| **AI chính** (tôi) | **Nền / critical path**: đổi lớp CSDL Rust sang **SQLite chung** + cầu nối sự kiện Rust→Node + **sửa 2 lỗi cổng** + hoàn thiện đủ tuyến news/tasks/requests + contract test xanh qua cổng | `nen/sqlite-cong` | ✅ **sở hữu core** |
| **Claude (terminal)** | Port **meetings (Cuộc họp)** — non-PII, viết theo dialect **SQLite**, trọn trong `meetings.rs` + đọc schema Node | `module/meetings` | ❌ chỉ file riêng |
| **Antigravity** | **Thiết kế + đặc tả Lark + mockup tĩnh** (chỉ markdown/HTML file riêng) — KHÔNG code nhạy cảm | `thiet-ke/lark` | ❌ chỉ docs/mockup |

Brief: [`CLAUDE2-meetings.md`](CLAUDE2-meetings.md) · [`ANTIGRAVITY-thiet-ke.md`](ANTIGRAVITY-thiet-ke.md).

## Luật chống va chạm

1. **Mỗi bên một git worktree riêng** (cùng máy → tránh đè cây làm việc & kẹt khóa `target/`). Tạo một lần:
   ```powershell
   cd "D:\code banqlda\CloneBase"
   git worktree add "..\CloneBase-meetings" -b module/meetings     # Claude terminal làm ở thư mục này
   git worktree add "..\CloneBase-lark"     -b thiet-ke/lark        # Antigravity làm ở thư mục này
   ```
   AI chính làm ở `D:\code banqlda\CloneBase` (nhánh `nen/sqlite-cong`). Mỗi worktree có `platform-rust/target`
   riêng → build không đụng nhau.
2. **File dùng chung chỉ AI CHÍNH sửa trên `main`:** `platform-web/src/main.rs`, `proxy.rs`, `auth.rs`,
   `platform-core/src/{rbac,scope,entity,files,migrate}.rs`, `Cargo.toml`, `DESIGN.md`, `demo.html`.
   Bên khác cần đổi các file này → để phần đó trong **nhánh riêng** của mình, AI chính gộp khi merge
   (hoặc nhắn AI chính). Không hai bên cùng sửa một file.
3. **Gộp qua PR:** mỗi bên `git push` nhánh của mình; AI chính review + merge vào `main`. Trước khi bắt
   đầu mỗi ngày: `git fetch` + rebase nhánh mình lên `main` mới.
4. **Thứ tự phụ thuộc:** nền (AI chính) là **critical path**. Claude-2 và Antigravity **làm song song ngay**,
   nhưng **chưa bật route thật qua cổng** cho module mới đến khi AI chính báo "nền đã merge" (lúc đó pool
   SQLite + AppState + cách bật-theo-cụm `PORTED_MODULES` đã sẵn). Trong lúc chờ: build + unit test trên nhánh.
5. **Lệnh thường trực (cả 3 bên):** không đưa PII/token/secret lên Git/Google/NotebookLM; git pull/rebase
   trước khi sửa, commit+push sau; theo `DESIGN.md`; kiểm quyền 4 tầng; admin không vượt quyền per-object;
   không dữ liệu giả; không sao chép mã/thương hiệu.
6. **⚠️ Antigravity gửi dữ liệu về Google** → chỉ giao việc non-PII, non-auth (xem brief Antigravity). Không
   bao giờ đưa cho nó mã auth/rbac, module dân/gpmb/hrm/lương, hay PII/token/secret.

## Đọc nền trước khi làm
`CloneBase/BAT-DAU-CHO-AI.md` → `platform-rust/docs/00-PHASE1-NEN-TANG.md` →
`platform-rust/docs/01-BAN-GIAO-TU-NODE-DOT3.md` (đặc biệt §3.3 SQLite chung + §3.1 lỗi cổng) →
`platform-rust/DESIGN.md`.
