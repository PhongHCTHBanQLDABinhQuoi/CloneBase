# HÀNG ĐỢI CÔNG VIỆC — CloneBase (tự vận hành nhiều AI song song)

> Đây là **nguồn sự thật** để các AI tự lấy việc tiếp theo **mà không cần hỏi ai**. Mỗi AI làm theo
> **lane (làn)** của mình, xong một việc thì theo **GIAO THỨC XONG VIỆC** (bên dưới) rồi tự lấy việc
> kế tiếp trong lane đó. Cập nhật 09/12/2026.

## GIAO THỨC XONG VIỆC (DONE) — làm đúng thứ tự, KHÔNG chờ người
Mỗi khi hoàn thành một mục trong lane của bạn:
1. **Kiểm thử đạt** mục đó (build OK; nếu là module: `tests/contract/<m>` chạy — xem gate bên dưới).
2. **Commit** (danh tính repo-local đã cấu hình) + ghi rõ việc đã làm.
3. **Đồng bộ:** `git fetch && git rebase origin/main` nhánh của bạn, rồi **push nhánh**.
4. **Đẩy tri thức lên NotebookLM** (bắt buộc, chỉ nội dung non-PII/non-secret):
   ```powershell
   powershell -ExecutionPolicy Bypass -File platform-rust\scripts\day-notebooklm.ps1 -Title "<ten ngan>" -File <file .md mo ta viec vua lam>
   ```
   (Nếu chưa có file mô tả, tạo nhanh 1 file `.md` tóm tắt kiến trúc/nghiệp vụ việc vừa làm.)
5. **Cập nhật backlog:** đánh dấu `[x]` mục vừa xong **trong lane của bạn**, ghi commit; đánh dấu
   `[~] (đang làm — <tên AI>)` cho mục kế tiếp bạn vừa nhận. **Chỉ sửa mục trong lane của mình.**
6. **Hợp nhất khi đạt gate** (xem từng lane) rồi **tự lấy mục kế tiếp** và làm tiếp — lặp lại cho đến
   khi lane hết việc. Chỉ **DỪNG + ghi chú** khi: hết việc trong lane, hoặc gặp **ranh giới bảo mật**,
   hoặc một hành động không thể đảo ngược/ngoài phạm vi (xem CLAUDE.md). Không bịa, không đoán.

**Quy tắc chống va chạm:** mỗi lane một nhánh + worktree riêng; chỉ AI chính (lane Nền) sửa file lõi
dùng chung (`main.rs`, `proxy.rs`, `auth.rs`, core, `Cargo.toml`, `DESIGN.md`, `demo.html`). Lane khác
cần đổi file chung → để trong nhánh mình + ghi vào backlog cho lane Nền gộp.

---

## LANE A — NỀN (AI chính, nhánh `nen/sqlite-cong`)
Gate hợp nhất: build OK + không phá route lõi. Sở hữu file lõi dùng chung.
- [x] Gating `PORTED_MODULES` ở gateway (commit `7204e3f`, đã vào main `cbeb08e`).
- [x] Chiến lược chuyển SQLite (neo theo lược đồ Node) — `platform-rust/docs/02-CHUYEN-SQLITE.md`.
- [~] **A1** — Plumbing: Cargo `sqlite` + `db.rs` SqlitePool (WAL/busy_timeout) + config path app.db +
      `lib.rs` alias pool + `0001_node_core.sql` (sao lược đồ Node); tạm vô hiệu module để core build.
- [ ] **A2** — Core SQL theo lược đồ Node: `seed.rs`/`bootstrap.rs`/`auth.rs`/`rbac.rs`/`scope.rs`
      (mảng→`IN (?,…)`, `$n`→`?`, tương thích cookie phiên). Mốc: gateway chạy trên app.db + đăng nhập được.
- [ ] **A3** — Cầu nối sự kiện Rust→Node (tuyến nội bộ 127.0.0.1 phát `ctx.events.emit`).
- [ ] **A4** — Neo lại module news→tasks→requests theo bảng Node, `tests/contract/<m>` 100% qua cổng →
      thêm vào `PORTED_MODULES`. (Lane B meetings cắm vào nền sau khi A2 xong.)
- [ ] Gộp DESIGN.md: fold token/thành phần Antigravity đề xuất ở cuối các mockup (`.timeline`,
      `.parallel-branches`, `.delegation-banner`, `--brand-ink`, `--focus-ring`…).

## LANE B — MODULE (Claude terminal, nhánh `module/<tên>` — mỗi module 1 nhánh)
Gate hợp nhất vào main: `tests/contract/<module>` **100% qua cổng** + `kiem-tuyen-gateway.mjs` sạch
cho module đó. Chưa đạt → để nhánh, KHÔNG merge; ghi lý do vào backlog. Viết **dialect SQLite**, đọc
schema Node ở `server/modules/<module>/`. Thứ tự (non-PII trước, PII-nặng CUỐI):
- [~] **meetings** (Cuộc họp) — đang làm.
- [ ] **booking** (Đặt phòng/tài nguyên)
- [ ] **goals** (Mục tiêu/OKR)
- [ ] **assets** (Tài sản)
- [ ] **tables** (Bảng dữ liệu nhiều chiều — kiểu Lark Base)
- [ ] **automation** (Liên kết tự động/bot)
- [ ] **workflow** (Quy trình)
- [ ] **delegation** (Ủy quyền — cần cho nâng cấp requests-Lark; ưu tiên nếu lane Nền yêu cầu)
- [ ] **timeoff** (Nghỉ phép) · **attendance** (Chấm công)
- [ ] **drive** (Tệp) · **esign** (Ký số) · **chat** (Tin nhắn)
- [ ] **kpi** · **dashboard** · **portal** · **onboarding** · **training** · **recruit** · **docs** (Văn thư NĐ30)
- [ ] *(CUỐI, PII-nặng, chỉ khi lane Nền đã sẵn authz kỹ)* **hrm** · **payroll** · **citizen** · **gpmb** · **ipm**

## LANE C — THIẾT KẾ (Antigravity, nhánh `thiet-ke/lark`)
Chỉ tạo `platform-rust/docs/lark/*.md` + `platform-rust/mockups/*.html` (file riêng). Gate hợp nhất:
chỉ chạm 2 thư mục đó → được tự merge vào main. **KHÔNG** chạm code/auth/PII (xem ANTIGRAVITY-thiet-ke.md).
- [x] requests-approval, meetings, chat, tables (đặc tả + mockup) — đã vào main `ed99379`.
- [x] **automation** (bot/luồng tự động kiểu Lark) — đặc tả + mockup
- [x] **portal / workplace** (cổng ứng dụng kiểu Lark) — đặc tả + mockup
- [x] **goals / OKR** (kiểu Lark OKR) — đặc tả + mockup
- [x] **docs / wiki** (soạn thảo cộng tác + wiki cây kiểu Lark Docs) — đặc tả + mockup
- [x] **timeoff + attendance** (nghỉ phép + chấm công kiểu Lark Attendance) — đặc tả + mockup
- [x] **drive + esign** (tệp + ký số) — đặc tả + mockup (hoàn tất toàn bộ Lane C — Antigravity)
