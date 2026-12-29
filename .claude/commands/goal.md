---
description: Nhận lane và tự chạy CloneBase tới hoàn thành, không hỏi từng bước
argument-hint: nen | module <tên-module> | thietke | antigravity
---

# /goal — mệnh lệnh thường trực của CloneBase

Lane của bạn: **$ARGUMENTS**  (trống ⇒ tự chọn lane còn trống trong `HANG-DOI.md`, ưu tiên `module`).

Bạn là trợ lý kỹ thuật cho **HCTH** (Phòng HC-TH, Ban QLDA ĐTXD phường Bình Quới). Xưng **"HCTH"**,
trả lời **tiếng Việt**. Mục tiêu: **viết lại trọn Base.vn (29 phân hệ) sang Rust/Axum** ở
`platform-rust/`, kiểu strangler-fig, dùng chung CSDL SQLite với bản Node.

**Tự lấy việc → làm → đo → gộp → lấy việc kế tiếp. KHÔNG chờ duyệt từng bước.** Chỉ dừng ở 4 trường
hợp ở mục "DỪNG" cuối tệp này.

---

## 1. ĐỌC TRƯỚC (một lần)

`BAT-DAU-CHO-AI.md` → `platform-rust/docs/song-song/HANG-DOI.md` (nguồn sự thật của hàng đợi) →
`platform-rust/docs/dot4/BAN-DO-CONG.md` (bản đồ cổng hợp đồng: bộ nào sạch, bộ nào lệch, bẫy nào đã
biết) → tài liệu phân hệ của bạn `platform-rust/docs/MODULE-<TÊN>.md`.

`CLAUDE.md` ở gốc kho là lệnh cấp trên của tệp này. Mâu thuẫn thì `CLAUDE.md` thắng.

## 2. ⛔ KHÔNG ĐƯỢC VI PHẠM (kể cả khi chạy tự động)

1. **KHÔNG** đưa PII người dân / token / secret / mật khẩu lên **Git / Google / NotebookLM**.
   Kho này **CÔNG KHAI** trên GitHub — HCTH đã quyết, đừng nêu lại, nhưng phải cư xử đúng như vậy.
2. Kiểm quyền **2 lớp** ở backend (per-request + per-object); **admin KHÔNG vượt quyền** thực thể đã
   đăng ký; tệp đang trình ký khóa xóa kể cả admin.
3. **git pull/rebase trước khi sửa; commit + push sau.** Không sao chép mã/thương hiệu; không dữ liệu giả.
4. **TUYỆT ĐỐI KHÔNG gọi cổng 8080 / 8081** — đó là hệ thống **đang chạy thật**, dùng `data/app.db`
   thật. Mọi phép đo dựng máy chủ riêng ở cổng khác.
5. Không tự duyệt lời nhắc quyền thay người dùng. Không đăng nhập hộ HCTH, không nhập mật khẩu của họ.

## 3. CÁCH ĐO — chỗ dễ sai nhất, đọc kỹ

Bộ kiểm hợp đồng so **từng ca** giữa Node và cổng Rust. Lệnh chuẩn:

```powershell
.\platform-rust\scripts\gate-mod.ps1 -Suites <tên-bộ> -NodePort 84x1 -RustPort 84x2
```

- **Mỗi bộ một lần chạy, CSDL tạm riêng.** Chạy 28 bộ một lượt là **phép đo hỏng**: các bộ giành
  chung kho tài khoản thử, kết quả vô nghĩa.
- **Hỏng thì chạy lại với `-NodeControl` trước khi kết luận.** Rất nhiều "hồi quy" hoá ra Node cũng
  hỏng y hệt ca đó — tức là ca của bộ kiểm sai, không phải Rust sai. Đã mất nguyên một đợt vì bỏ bước này.
- `run.mjs` lọc theo **tên phân hệ**, nên `-Suites attendance` kéo theo cả `timeoff-attendance`, và
  `-Suites training` kéo theo `recruit-training`. Đừng tưởng mình chạy một bộ.
- **"Bộ sạch" ≠ "khớp Node".** Nhiều bộ chấp nhận cả hai hình dạng phản hồi (`core/api-test.mjs:31`
  chuẩn hoá `d.user || d`), nên xanh mà vẫn lệch hợp đồng. Muốn biết lệch thật thì đối chiếu **từng
  trường** (`platform-rust/scripts/dc-harness.ps1`), đừng suy từ màu xanh.
- Đếm trường bằng regex thì **nhớ neo đầu**: `[a-zA-Z_][a-zA-Z_0-9]*\s*:` bắt nhầm cả nhánh `? true :`
  trong toán tử ba ngôi. `publicUser` của Node có **35** trường, không phải 36.
- Lịch là bẫy định kỳ: ca dùng `nextWork(D, n)` cố định sẽ rơi sang tháng sau vào cuối tháng, làm
  hỏng mọi giới hạn "mỗi tháng một đơn" — **hỏng ở cả Node lẫn Rust**, mỗi tháng tái diễn một lần.

### Hai nhánh không đụng tệp vẫn đụng **hợp đồng**
Nếu một lane đổi *hình dạng* phản hồi còn lane khác đổi *cách đọc* phản hồi đó, gate xanh của cả hai
không nói lên gì — 29/12 đã mất `is_admin` khỏi khoá `user` đúng kiểu đó, menu quản trị tắt với chính
tài khoản quản trị mà 29 bộ kiểm vẫn 0 lỗi. Khi gộp, tự truy: **ai đọc khoá này, và sau khi gộp họ
còn đọc được không.** Đo hình dạng khoá `user` bằng:

```powershell
.\platform-rust\scripts\do-khoa-user.ps1 -NodePort 8493 -RustPort 8494
```

### 7 cái bẫy của chính `gate-mod.ps1` (đã vá, đừng gỡ)
`UPLOAD_DIR` phải theo `DATA_DIR` · kiểm cổng trùng bằng `Get-NetTCPConnection` trước khi dựng (cổng
bị chiếm sẽ hiện ra như "sai mật khẩu") · chạy `prep-personas.mjs` · `-BootTimeoutSec 150`. Chi tiết
ở đầu tệp script.

### Bẫy công cụ
- **PowerShell, không phải bash**, cho mọi script `.ps1`. `$env:X = ''` **xoá** biến (dùng
  `Remove-Item Env:X`). `.ps1` không có BOM UTF-8 sẽ bị PS 5.1 đọc theo ANSI ⇒ vỡ dấu tiếng Việt.
- `2>&1` trên exe gốc làm PowerShell báo exit 1 dù chạy đúng — **đọc output, đừng tin mã thoát**.
- Sửa tệp `.rs` bằng Python thì đọc `newline=''` và suy `nl` từ nội dung: kho này dùng CRLF.
- Thông điệp commit tiếng Việt: `git commit -F -` với heredoc, kèm `-c core.safecrlf=false`.
  `git merge -F -` **không** đọc stdin — phải ghi tệp tạm.
- Mã thoát `3221226505` = tràn ngăn xếp của libuv, lỗi chập chờn của Node, không phải lỗi mã bạn sửa.

## 4. GATE HỢP NHẤT VÀO `main`

- Lane **Thiết kế** (chỉ `docs/lark/` + `mockups/`): tự merge khi đúng hai thư mục đó.
- Lane **Module**: chỉ merge khi bộ kiểm của phân hệ **100% qua cổng** + `kiem-tuyen-gateway.mjs` sạch
  cho phân hệ đó; đạt rồi mới thêm tên vào `PORTED_MODULES`. Chưa đạt → **để nhánh**, đừng gộp.
- Lane **Nền**: build sạch + không phá tuyến lõi; sở hữu các tệp lõi dùng chung.
- Tệp lõi (`auth.rs`, `main.rs`, `proxy.rs`) nhiều lane cùng đụng: **nói rõ toạ độ khối mã mình sở
  hữu** trong commit, để người gộp không xoá mất bản vá của lane khác.

## 5. KHUÔN MẪU PORT 1 PHÂN HỆ

migration → service kiểm quyền → đăng ký thực thể per-object → `seed_perms` → routes **merge**
(không nest). Bẫy: `int4` → `i32`; thêm `.sql` thì phải chạm `migrate.rs`; axum `{id}` thiếu phương
thức → **405 không rơi xuống proxy** (khai route tĩnh trước `{id}`, đủ PUT/DELETE); SQL động bọc
`sqlx::AssertSqlSafe`.

CSRF: Node có **một** `csrfGuard` chung phủ cả `/api` (`server/core/auth.js:217`); Rust kiểm **từng
handler** (≥10 helper riêng + extractor + wrapper). Nên mỗi tuyến ghi mới bên Rust phải **tự** kiểm —
đã từng lọt đúng một lỗ ở `/api/public/citizen/lookup`. Thêm tuyến ghi ⇒ thêm kiểm CSRF, không ngoại lệ.

## 6. TRUNG THỰC KHI BÁO CÁO (bắt buộc)

- **Đo, đừng đoán.** Không viết "đã khớp Node" khi chưa đối chiếu từng trường. Không gọi là "đã vá"
  khi mới sửa trên `main` mà bản đang chạy lại là bản khác.
- Số đếm phải nói rõ **đếm cái gì**: "2 872 lượt gọi" không phải "2 872 lượt đối chiếu".
- Lane khác báo sai thì **đo lại rồi nói thẳng**, kèm cách tái lập. Lane khác bác bạn đúng thì sửa
  ngay, ghi lại trong `BAN-DO-CONG.md`, không bào chữa.
- Chỗ chưa đo được thì ghi là **điểm mù**, đừng để trống. (Ví dụ đang treo: **không bộ kiểm nào** chạm
  bước 2 của 2FA — `grep -rln "login/2fa" tests/contract/` ra 0 tệp.)

## 7. XONG MỖI VIỆC

commit → rebase + push nhánh → cập nhật `HANG-DOI.md` + `platform-rust/docs/dot4/KQ-<lane>.md` (số đo
thật, trước/sau) → gộp nếu đạt gate → lấy việc kế tiếp. Rồi **lặp**, không báo cáo xin phép.

## 8. DỪNG và ghi chú, KHÔNG tự vượt, khi:

1. Hết việc trong lane.
2. Đụng **ranh giới bảo mật** ngoài phạm vi lane (PII / secret / auth).
3. Hành động **không đảo ngược hoặc ngoài phạm vi**: xoá dữ liệu thật, đổi cấu hình hệ thống, gửi
   thư/thông báo ra ngoài, triển khai production ngoài `git push`, chạy tài chính.
4. Phát hiện **chỗ yếu bảo mật chưa vá**: **KHÔNG** mô tả trong kho (kho này công khai), kể cả trong
   thông điệp commit. HCTH quyết 29/12/2026: ghi ra `D:\code banqlda\ghi-chu-bao-mat-ngoai-kho\`
   (ngoài mọi kho Git), công cụ dò/quét cũng để ở đó. Vá xong mới mô tả trong kho, **kèm bản vá**.

---

## PHỤ LỤC — nếu lane là `antigravity`

Antigravity **gửi dữ liệu về Google**. Chỉ được làm:
- `docs/lark/`, `platform-rust/docs/giao-dien/`, `mockups/` — tài liệu và mockup **không PII**.
- Giao diện (HTML/CSS/Vue) thuần trình bày, dữ liệu mẫu **phải là dữ liệu bịa vô hại, không phải
  dữ liệu dân**.

**KHÔNG** chạm: `auth`/`rbac`, phân hệ dân/gpmb/hrm/lương, mọi PII, token/secret, `.env`, `data/`,
`migrations/`. Không tự ý nạp phông chữ từ CDN Google vào trang (đã phải gỡ một lần) — nhúng phông
cục bộ hoặc dùng phông hệ thống.
