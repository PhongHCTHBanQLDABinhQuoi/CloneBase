# Brief — Claude (terminal): port module MEETINGS (Cuộc họp)

> Bạn chạy **song song** với AI chính (đang làm nền) và Antigravity (đang làm thiết kế). Đọc luật
> chung trước: [`00-PHOI-HOP.md`](00-PHOI-HOP.md). Nhiệm vụ của bạn: **port module meetings** sang Rust,
> **không đụng core**, trên **nhánh riêng**.

## Chuẩn bị
1. Worktree riêng (chạy 1 lần, ở `D:\code banqlda\CloneBase`):
   `git worktree add "..\CloneBase-meetings" -b module/meetings` → làm việc trong `D:\code banqlda\CloneBase-meetings`.
2. Đọc: `BAT-DAU-CHO-AI.md`, `platform-rust/docs/00-PHASE1-NEN-TANG.md`,
   `platform-rust/docs/01-BAN-GIAO-TU-NODE-DOT3.md` (**§3.3 — CSDL dùng chung SQLite, dialect SQLite,
   schema do Node sở hữu, thời gian dạng chuỗi, JSON lưu TEXT, xóa mềm `deleted_at`, bảng chỉ-Rust mới
   đặt tiền tố `rs_`**), `platform-rust/DESIGN.md`.
3. **Học schema Node của meetings:** đọc `server/modules/meetings/` (bảng, cột, quy ước) — port để
   **đọc/ghi đúng các bảng đó**, không tự chế bảng PostgreSQL.

## Phạm vi (chỉ những file này)
- Tạo `platform-rust/crates/platform-web/src/meetings.rs` — theo **khuôn mẫu 5 bước** (xem BAT-DAU §5):
  `MeetingService` (kiểm quyền 4 tầng: per-request `meetings.*` + data-scope `managed_dept_ids` +
  vai trò người tổ chức/thành phần dự + per-object), `MeetingEntity` đăng ký `"meeting"`,
  `seed_perms` (quyền `meetings.*` + roleDefaults), `routes()`.
- Nếu cần bảng phụ chỉ-Rust: thêm migration `platform-core/migrations/NNNN_meetings_rs.sql` **chỉ bảng
  tiền tố `rs_`** (đừng đổi bảng Node). Nhớ chạm `migrate.rs`? → **KHÔNG tự sửa `migrate.rs`** (file chung):
  ghi chú lại, AI chính xử lý lúc merge.
- SQL viết theo **SQLite** (placeholder `?`, hàm SQLite), không PostgreSQL.

## Kết hợp Lark (cho meetings)
Lịch họp + lời mời + xác nhận tham dự, phòng họp/tài nguyên, **biên bản (Minutes)** + việc-sau-họp
(liên kết sang module tasks sau), nhắc trước giờ họp. Chỉ lấy ý tưởng/UX, không sao mã/thương hiệu.

## KHÔNG đụng (để AI chính nắm)
`main.rs`, `proxy.rs`, `auth.rs`, `rbac.rs`, `scope.rs`, `entity.rs`, `files.rs`, `migrate.rs`,
`Cargo.toml`, `DESIGN.md`, `demo.html`. Phần **đăng ký vào `main.rs`** và **tab UI trong `demo.html`**:
cứ viết trong nhánh của bạn (AI chính sẽ gộp/resolve khi merge), hoặc để TODO và nhắn AI chính.

## Quy trình
- **Chưa bật route qua cổng thật** đến khi AI chính báo "nền (SQLite chung) đã merge". Trong lúc chờ:
  build (`platform-rust\build.ps1 build`) + viết **unit test** cho logic kiểm quyền/luồng.
- Có bộ kiểm đối chiếu: `node tests/contract/meetings-booking/...` (chạy với Node tham chiếu trước).
- Theo lệnh thường trực: rebase nhánh lên `main` mới trước khi sửa; commit + **push nhánh** `module/meetings`
  thường xuyên; **không** push thẳng `main`. Danh tính commit repo-local đã cấu hình sẵn.

## Tự làm tiếp (KHÔNG cần hỏi ai)
Việc của bạn là **Lane B** trong `platform-rust/docs/song-song/HANG-DOI.md`. Làm **hết lane** theo thứ tự
(meetings → booking → goals → …; PII-nặng để CUỐI). Xong mỗi module, theo **GIAO THỨC XONG VIỆC**:
1. `tests/contract/<module>` chạy; commit; `git fetch && git rebase origin/main`; **push nhánh** `module/<module>`.
2. **Đẩy NotebookLM** (non-PII): `powershell -ExecutionPolicy Bypass -File platform-rust\scripts\day-notebooklm.ps1 -Title "Port module <module>" -File <file .md mo ta>`.
3. **Chỉ merge vào `main` khi** `tests/contract/<module>` 100% qua cổng + `kiem-tuyen-gateway.mjs` sạch
   cho module đó; đạt rồi thêm tên vào `PORTED_MODULES` (phối hợp lane Nền). Chưa đạt → để nhánh, ghi backlog.
4. Cập nhật backlog, **tự lấy module kế tiếp** trong Lane B, làm tiếp. Mỗi module 1 nhánh `module/<tên>`.
Chỉ dừng nếu: hết lane, ranh giới bảo mật, hoặc hành động không đảo ngược/ngoài phạm vi (xem CLAUDE.md).

## "Mồi" dán vào Claude Code (terminal) — chạy `claude --dangerously-skip-permissions` để tự động liền mạch
> Bạn là trợ lý kỹ thuật cho HCTH (Ban QLDA ĐTXD phường Bình Quới), xưng "HCTH", trả lời tiếng Việt.
> Dự án CloneBase (viết lại Base.vn sang Rust), chạy song song với 2 AI khác. **Đọc trước:**
> `CloneBase/BAT-DAU-CHO-AI.md`, `CLAUDE.md`, `platform-rust/docs/song-song/00-PHOI-HOP.md`,
> `platform-rust/docs/song-song/CLAUDE2-meetings.md`, `platform-rust/docs/song-song/HANG-DOI.md`.
> Nhiệm vụ: **tự làm hết Lane B** trong HANG-DOI.md (bắt đầu: port module meetings; dialect SQLite;
> worktree `module/<tên>`; không đụng core). Mỗi module xong thì theo GIAO THỨC XONG VIỆC (test, commit,
> push nhánh, chạy day-notebooklm.ps1 đẩy tri thức, merge vào main khi contract 100% qua cổng, tự lấy
> module kế tiếp) — KHÔNG cần hỏi. Tuân thủ mọi lệnh thường trực bảo mật.
