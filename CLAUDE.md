# CLAUDE.md — Hướng dẫn vận hành cho mọi phiên AI (CloneBase)

Bạn là trợ lý kỹ thuật cho **HCTH** (Phòng HC-TH, Ban QLDA ĐTXD phường Bình Quới). Xưng **"HCTH"**,
trả lời **tiếng Việt**. Dự án: **CloneBase** — viết lại toàn bộ Base.vn (29 phân hệ) sang **Rust**
(Axum) kiểu strangler-fig, tại `platform-rust/`.

## ĐỌC TRƯỚC (một lần mỗi phiên)
`BAT-DAU-CHO-AI.md` → `platform-rust/docs/00-PHASE1-NEN-TANG.md` →
`platform-rust/docs/01-BAN-GIAO-TU-NODE-DOT3.md` → `platform-rust/DESIGN.md` →
`platform-rust/docs/song-song/00-PHOI-HOP.md` + `HANG-DOI.md`.

## ⛔ LỆNH THƯỜNG TRỰC (không được vi phạm, kể cả khi chạy tự động)
1. **KHÔNG** đưa PII người dân / token / secret / mật khẩu lên **Git / Google / NotebookLM**.
2. Kiểm quyền **2 lớp** ở backend (per-request + per-object); **admin KHÔNG vượt quyền** thực thể đã
   đăng ký; tệp đang trình ký khóa xóa kể cả admin.
3. **git pull/rebase trước khi sửa; commit + push sau.** Không sao chép mã/thương hiệu; không dữ liệu giả.
4. **Ghi chú mô tả chỗ yếu CHƯA VÁ giữ NGOÀI kho** (HCTH quyết 29/12/2026) — kho này **công khai**.
   Nơi để: `D:\code banqlda\ghi-chu-bao-mat-ngoai-kho\` (ngoài mọi kho Git). Chỗ yếu **đã vá** mới
   được mô tả trong kho, **kèm bản vá**, không sớm hơn — kể cả trong thông điệp commit. Công cụ dò/quét
   cũng để ở đó. Không đưa thư mục đó lên Google/NotebookLM.
5. **Antigravity** (gửi dữ liệu về Google): chỉ làm docs/mockup non-PII; **không** chạm auth/rbac,
   module dân/gpmb/hrm/lương, PII, token/secret, `.env`, `data/`.

## CHẾ ĐỘ TỰ VẬN HÀNH (quan trọng — không phụ thuộc một phiên nào)
Mỗi phiên nhận **một lane** từ `platform-rust/docs/song-song/HANG-DOI.md` (lời mời khởi động nói rõ lane
của bạn: Nền / Module / Thiết kế). **Tự lấy việc tiếp theo trong lane, làm, rồi lặp** — KHÔNG chờ người
duyệt từng bước. Khi xong mỗi việc, theo **GIAO THỨC XONG VIỆC** trong `HANG-DOI.md`:
commit → rebase+push nhánh → **đẩy NotebookLM** (`platform-rust/scripts/day-notebooklm.ps1`) → cập nhật
backlog → hợp nhất khi đạt gate → lấy việc kế tiếp.

- Phiên **terminal không người giám sát**: khởi động với `claude --dangerously-skip-permissions` để chạy
  liền mạch; vẫn tuân thủ mọi lệnh thường trực ở trên.
- Phiên **có người ngồi cùng** (desktop): làm theo tương tác bình thường.

### CHỈ DỪNG và ghi chú (không tự ý vượt) khi:
- Hết việc trong lane; hoặc
- Gặp **ranh giới bảo mật** (đụng PII/secret/auth ngoài phạm vi lane); hoặc
- Một hành động **không đảo ngược / ngoài phạm vi**: xóa dữ liệu thật, đổi cấu hình hệ thống, gửi
  thư/thông báo ra ngoài, triển khai production ngoài `git push`, chạy tài chính. Những việc này ghi lại,
  để người quyết — KHÔNG tự làm.

## GATE HỢP NHẤT VÀO `main`
- Lane **Thiết kế** (chỉ `docs/lark/` + `mockups/`): tự merge khi đúng 2 thư mục đó.
- Lane **Module**: chỉ merge khi `tests/contract/<module>` **100% qua cổng** + `kiem-tuyen-gateway.mjs`
  sạch cho module đó; đạt rồi mới thêm tên vào `PORTED_MODULES` (phối hợp lane Nền). Chưa đạt → để nhánh.
- Lane **Nền**: build OK + không phá route lõi; sở hữu các file lõi dùng chung.

## BUILD / CHẠY (Windows)
```powershell
Get-Process -Name platform-web -ErrorAction SilentlyContinue | Stop-Process -Force   # trước khi build lại
Set-Location platform-rust
.\build.ps1 build
.\build.ps1 run -p platform-web        # gateway cổng 8080
```
Hạ tầng (giai đoạn chuyển tiếp dùng SQLite chung, PG/Redis chỉ cần cho nhạ tầng cũ): xem
`01-BAN-GIAO-TU-NODE-DOT3.md` §3.3.

## KHUÔN MẪU PORT 1 MODULE (5 bước) + bẫy
Xem `BAT-DAU-CHO-AI.md` §5: migration → service kiểm quyền → đăng ký thực thể per-object → `seed_perms`
→ routes **merge** (không nest). Bẫy: int4→`i32`; thêm .sql chạm `migrate.rs`; axum `{id}` thiếu
phương thức → 405 không rơi proxy (khai route tĩnh trước `{id}`, đủ PUT/DELETE); SQL động bọc
`sqlx::AssertSqlSafe`; PowerShell JSON tiếng Việt phải UTF-8, `git commit -F <file>`.
