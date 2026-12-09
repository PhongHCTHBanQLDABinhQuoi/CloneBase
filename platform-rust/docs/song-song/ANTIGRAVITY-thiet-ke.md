# Brief — Antigravity: THIẾT KẾ + ĐẶC TẢ LARK + MOCKUP (chỉ docs/HTML)

> Bạn chạy **song song** với 2 AI khác. Nhiệm vụ: soạn **đặc tả chức năng (lấy cảm hứng Lark)** và
> **mockup giao diện tĩnh** cho các module sắp làm — **chỉ tạo file markdown/HTML riêng**, KHÔNG viết
> code backend, KHÔNG đụng file dùng chung. Đọc luật chung: [`00-PHOI-HOP.md`](00-PHOI-HOP.md).

## ⛔ RANH GIỚI BẢO MẬT (BẮT BUỘC — đọc trước tiên)
Antigravity gửi dữ liệu về Google, nên **TUYỆT ĐỐI KHÔNG** nhận, đọc, mở, hay tạo bất kỳ thứ nào sau đây:
- Mã **xác thực/phân quyền**: `auth.rs`, `rbac.rs`, `scope.rs`, `entity.rs`, `files.rs`, bất kỳ logic
  đăng nhập/phiên/quyền.
- Module **nhạy cảm / có PII**: công dân/tiếp dân (`citizen`), bồi thường–GPMB (`gpmb`), nhân sự
  (`hrm`), lương (`payroll`). Không đọc dữ liệu công dân dưới mọi dạng.
- **Bí mật**: token, mật khẩu, khóa, file `.env`, thư mục `data/`, mọi tệp `*.db`.

→ Nếu một việc đòi chạm các thứ trên: **dừng, không làm**, báo lại để AI chính (Claude) làm.

## Được phép đọc (non-PII)
`platform-rust/DESIGN.md`, `platform-rust/docs/00-PHASE1-NEN-TANG.md`,
`platform-rust/docs/01-BAN-GIAO-TU-NODE-DOT3.md`, `docs/08-DOI-CHIEU-CHUC-NANG-CHI-TIET.md` (đối chiếu
chức năng Base, non-PII), và mô tả **module non-PII** (bảng tin, công việc, đề xuất, họp, chat, tables,
automation, portal).

## Việc cần làm (output CHỈ là 2 loại file dưới)
1. **Đặc tả chức năng Lark** — markdown trong `platform-rust/docs/lark/<module>.md`, mỗi module gồm:
   luồng nghiệp vụ, danh sách **trường dữ liệu đề xuất**, **API đề xuất** (đường dẫn + mục đích, không
   cần code), và điểm "cảm hứng Lark". Ưu tiên:
   - `requests-approval.md` — nâng cấp Đề xuất theo Lark Approval: **ủy quyền (delegation)**, **CC/đồng-kính**,
     **rẽ nhánh điều kiện động**, **nhắc hạn + duyệt nhanh trong thông báo**, e-sign.
   - `meetings.md`, `chat.md`, `tables.md` — mô tả bản Lark tương ứng.
2. **Mockup UI tĩnh** — `platform-rust/mockups/<module>.html`: trang HTML **độc lập** minh họa giao diện
   theo **tokens & app shell của DESIGN.md** (màu navy `#0f172a` + nhấn `#0369a1`, phông Be Vietnam Pro,
   icon SVG, không emoji). **KHÔNG sửa `demo.html` hay `DESIGN.md`** (file dùng chung của AI chính) — chỉ
   tạo file mockup mới. Nếu thấy thiếu token/thành phần, **ghi đề xuất vào cuối file mockup** để AI chính
   gộp vào DESIGN.md.

## KHÔNG đụng
Mọi file `.rs`, `main.rs`, `proxy.rs`, `Cargo.toml`, `demo.html`, `DESIGN.md`, migrations, `data/`, `.env`.
Chỉ tạo file mới trong `platform-rust/docs/lark/` và `platform-rust/mockups/`.

## Quy trình
Worktree riêng (chạy 1 lần ở `D:\code banqlda\CloneBase`):
`git worktree add "..\CloneBase-lark" -b thiet-ke/lark` → làm trong `D:\code banqlda\CloneBase-lark`.
Commit + **push nhánh** `thiet-ke/lark`; **không** push `main`. Theo lệnh thường trực.

## Tự làm tiếp (KHÔNG cần hỏi ai)
Việc của bạn nằm ở **Lane C** trong `platform-rust/docs/song-song/HANG-DOI.md`. Làm **hết lane**: xong
một mục (đặc tả + mockup một phân hệ) thì theo **GIAO THỨC XONG VIỆC** trong HANG-DOI.md:
1. Commit; `git fetch && git rebase origin/main`; **push nhánh** `thiet-ke/lark`.
2. **Đẩy tri thức lên NotebookLM** (bắt buộc, non-PII):
   `powershell -ExecutionPolicy Bypass -File platform-rust\scripts\day-notebooklm.ps1 -Title "Thiet ke Lark <phan he>" -File platform-rust\docs\lark\<phan he>.md`
3. Vì chỉ chạm `docs/lark/` + `mockups/` → **tự merge vào `main`** rồi tự lấy **mục kế tiếp trong Lane C**.
4. Lặp đến khi Lane C hết. Chỉ dừng nếu gặp ranh giới bảo mật. Việc tiếp theo ngay: **automation**.

## "Mồi" dán vào Antigravity
> Bạn soạn tài liệu thiết kế cho dự án CloneBase (viết lại Base.vn). Chỉ tạo **file markdown đặc tả** và
> **mockup HTML tĩnh**, KHÔNG viết code backend, KHÔNG đụng file dùng chung. **Đọc trước:**
> `platform-rust/docs/song-song/ANTIGRAVITY-thiet-ke.md`, `CLAUDE.md`, `platform-rust/docs/song-song/HANG-DOI.md`
> và tuân thủ **đúng** ranh giới bảo mật (tuyệt đối không chạm auth/rbac, module công dân/gpmb/hrm/lương,
> PII, token/secret, .env, data/). Làm theo DESIGN.md. **Tự làm hết Lane C trong HANG-DOI.md** (việc kế
> tiếp: automation), mỗi mục xong thì theo GIAO THỨC XONG VIỆC (commit, push nhánh thiet-ke/lark, chạy
> day-notebooklm.ps1 đẩy tri thức, tự merge vào main, tự lấy mục kế tiếp) — KHÔNG cần hỏi.
