# BẮT ĐẦU Ở ĐÂY — Bàn giao cho phiên AI mới (CloneBase)

> **Mục đích:** đưa riêng file này (hoặc đoạn "mồi" ở §8) cho **bất kỳ phiên Claude/AI mới nào**
> (kể cả tài khoản khác) để tiếp tục dự án **mà không phải dạy lại từ đầu**.
> File này chỉ chứa **tri thức** (mang theo được qua git). **Quyền truy cập** (mật khẩu, token,
> khóa) KHÔNG nằm trong file này — xem §7 để biết chúng ở đâu và cách thiết lập.

---

## 0. TL;DR cho AI — đọc 4 nguồn này TRƯỚC khi làm gì

1. **File này** — tổng quan + quy trình + quy tắc bắt buộc.
2. **`platform-rust/docs/00-PHASE1-NEN-TANG.md`** — nền tảng, stack, bố cục crate, lộ trình port.
3. **`platform-rust/docs/01-BAN-GIAO-TU-NODE-DOT3.md`** — **quyết định MỚI NHẤT** (giai đoạn chuyển
   tiếp dùng **chung SQLite** với Node, không dùng PostgreSQL ngay) + 2 lỗi cổng phải sửa trước khi
   port thêm + bộ kiểm thử đối chiếu `tests/contract/`.
4. **NotebookLM "banqldabinhquoi.com — Tri thức dự án"** (notebook id
   `de23781a-d849-4590-b645-8b1e7eaac506`) — kho **hỏi–đáp đầy đủ**: tài liệu kiến trúc + lịch sử
   dự án + **nhật ký chat mọi phiên trước**. Hỏi ở đây khi cần "trước đây đã quyết/làm gì". (Đọc được
   NotebookLM cần token — xem §7.)

---

## 1. Dự án là gì

**CloneBase** (`D:\code banqlda\CloneBase`, repo GitHub `PhongHCTHBanQLDABinhQuoi/CloneBase`) =
**dựng lại từ đầu toàn bộ bộ Base.vn** cho Ban QLDA ĐTXD phường Bình Quới — **29 phân hệ** (bảng tin,
công việc, đề xuất–phê duyệt, văn thư, dự án đầu tư, bồi thường–GPMB, tiếp công dân, HRM, KPI, họp,
chat, ký số, lương, chấm công… ). Có PII công dân → bảo mật là ưu tiên số một.

**Hai bản chạy song song (strangler-fig):**
- **Bản Node** (`server/`, `public/`) — bản cũ, đang chạy. **Dừng thêm chức năng** (chỉ sửa lỗi),
  giữ chạy đến khi bản Rust thay hết.
- **Bản Rust** (`platform-rust/`) — bản đang viết lại. Gateway Axum đứng trước; phân hệ **đã port**
  thì Rust xử lý, **chưa port** thì proxy ngược sang Node. Đây là nơi tập trung công sức.

**Mục tiêu HCTH:** port **TOÀN BỘ** 29 phân hệ sang Rust (an toàn: phân hệ **không-PII trước**,
PII-nặng — công dân/gpmb/hrm/lương — **để cuối**, với kiểm quyền per-object kỹ).

---

## 2. Kho tri thức — 4 lớp và cách nạp

| Lớp | Ở đâu | Dùng khi | Có sẵn cho AI mới? |
|---|---|---|---|
| **Repo docs** | `docs/` và `platform-rust/docs/` trong repo | Kiến trúc, quyết định, khuôn mẫu | ✅ theo git — luôn có |
| **Tài liệu này** | `BAT-DAU-CHO-AI.md` (gốc repo) | Điểm khởi đầu, mục lục | ✅ theo git |
| **NotebookLM** | notebook id ở §0.4 | Hỏi–đáp đầy đủ + nhật ký mọi phiên | ⚠️ cần token (xem §7) |
| **Bộ nhớ Claude** | `C:\Users\ADMIN\.claude\projects\...\memory\` + skill `tri-thuc-tong-banqlda` | Tự nạp mỗi phiên **trên máy này** | ❌ gắn máy/tài khoản — xem §7 |

> **Quy ước AI:** xưng **"HCTH"**, trả lời **tiếng Việt**. Mọi câu hỏi "trước đây làm/quyết gì" →
> tra NotebookLM hoặc bộ nhớ trước khi đoán.

---

## 3. LỆNH THƯỜNG TRỰC (bảo mật) — KHÔNG được vi phạm

1. **TUYỆT ĐỐI KHÔNG** đưa lên NotebookLM / Git / Google: **PII công dân, token, secret, mật khẩu**.
2. Dữ liệu PII công dân chỉ nằm trong hạ tầng dữ liệu (SQLite/`ct_*`/`gpmb_owners`), **không** lên
   Git/Google.
3. **git pull trước khi sửa code; commit + push ngay sau** (deploy = git push tự động; tránh đè code).
4. **Mỗi khi tạo bộ nhớ mới / làm xong việc đáng kể → cập nhật thêm 1 nguồn lên NotebookLM** (chỉ
   nội dung **không-PII, không secret**).
5. Backend **kiểm quyền 2 lớp**: per-request (quyền thao tác) **lẫn** per-object (từng bản ghi);
   **admin KHÔNG vượt quyền** thực thể đã đăng ký (vd văn bản mật, tệp đang trình ký). Không rò dữ
   liệu chéo phòng/đơn vị.
6. **Antigravity gửi dữ liệu về Google** → KHÔNG đưa cho nó PII/token/secret; không giao module
   công dân/gpmb hay mã auth/rbac.
7. Không sao chép mã nguồn / thương hiệu độc quyền. Không dữ liệu giả trong môi trường thật.
8. Danh tính commit (repo-local): `PhongHCTHBanQLDABinhQuoi <PhongHCTHBanQLDABinhQuoi@users.noreply.github.com>`.

---

## 4. Dựng & chạy (Windows, PowerShell)

> **Toolchain:** Rust **GNU** (MinGW-w64), **không** MSVC/VS. Luôn build/chạy **qua wrapper**
> `platform-rust/build.ps1` (nó prepend MinGW vào PATH). Giữ build **pure-Rust** (tránh crate cần C).

```powershell
# Dừng tiến trình cũ (exe bị khóa trên Windows) TRƯỚC khi build lại:
Get-Process -Name platform-web -ErrorAction SilentlyContinue | Stop-Process -Force

# Build / chạy:
cd "D:\code banqlda\CloneBase\platform-rust"
.\build.ps1 build
.\build.ps1 run -p platform-web
```

- **Gateway Rust:** cổng **8080**. **Node upstream:** cổng **8081** (route chưa port → proxy sang
  đây; Node không chạy thì route đó trả 502 — đúng strangler-fig).
- **Trang demo smoke-test:** phục vụ ở `/` và `/app` (từ `platform-web/src/demo.html`, nhúng bằng
  `include_str!` → **phải build lại** sau khi sửa demo.html).
- **CSDL (giai đoạn chuyển tiếp — quyết định 09/12):** dùng **chung tệp SQLite của Node**
  (`<DATA_DIR>/app.db`, WAL), Rust mở bằng `sqlx` tính năng `sqlite`. Schema do **Node sở hữu**;
  bảng chỉ-Rust đặt tiền tố `rs_`. (Docker/PostgreSQL/Redis **chưa cần** cho đến mốc cắt — chi tiết
  `01-BAN-GIAO-TU-NODE-DOT3.md` §3.3.)
- **Admin lần đầu** (cổng Rust trên CSDL trống) không có mật khẩu và không ghi tệp nào; cấp liên kết đặt
  mật khẩu dùng một lần bằng `platform-web lien-ket-admin <địa chỉ>` (cơ quan dưới `dinh-tuyen`:
  `dinh-tuyen lien-ket <ma>`). Bản Node cũng không ghi tệp: `node server/lien-ket-admin.js <địa chỉ>`.

---

## 5. KHUÔN MẪU port 1 phân hệ (lặp cho cả 29) + bẫy thường gặp

**5 bước (đã dùng cho news, tasks, requests):**
1. **Migration** `NNNN_<mod>.sql` trong `platform-core/migrations/` (giai đoạn chuyển tiếp: đọc/ghi
   đúng bảng Node hiện có; bảng mới chỉ-Rust mới đặt `rs_`).
2. **Service** bọc kiểm quyền (can_view/can_edit/can_manage + `visible_where` theo data-scope phòng ban).
3. **Đăng ký thực thể per-object** vào `EntityRegistry` (`can_view/can_comment/can_attach` từng bản ghi).
4. **`seed_perms`** (quyền `<mod>.*` + roleDefaults theo vai trò).
5. **Routes** `merge` (KHÔNG `nest`) vào gateway, để `/api/<mod-khác>` còn proxy sang Node.

**Bẫy đã gặp (nhớ để khỏi vấp lại):**
- **sqlx int4 vs int8:** cột `INTEGER` (int4) phải decode `i32`, KHÔNG `i64`; `count(*)` là int8→`i64`.
  Sai kiểu → lỗi decode lúc chạy (vd 500 khi submit đề xuất, bug `SELECT 1`).
- **Thêm .sql mới** → cargo không tự biên dịch lại `platform-core` (macro nhúng lúc build) → **chạm
  `migrate.rs`** để buộc re-embed.
- **axum 0.8:** segment tĩnh (`projects`/`counts`…) ưu tiên hơn `{id}`. **NHƯNG** nếu Rust có
  `/api/x/{id}` mà thiếu phương thức (chỉ GET) → PUT/DELETE trả **405, không rơi xuống proxy**; và
  `/api/x/<tên>` có thể bị `{id}` **nuốt nhầm**. → Chỉ bật phân hệ khi đã port **đủ mọi tuyến** và
  `tests/contract/<mod>` đạt 100% **qua cổng** (xem `01-BAN-GIAO-TU-NODE-DOT3.md` §3.1, Phụ lục A).
- SQL động → bọc `sqlx::AssertSqlSafe(format!(...))` (chỉ khi ghép hằng số an toàn).
- **PowerShell UTF-8:** gửi JSON tiếng Việt phải encode UTF-8 (tránh Latin-1 làm hỏng dấu); `git commit`
  dùng `-F <file>` (here-string `@'...'@` làm đối số bị PowerShell tách sai).
- **Kiểm đối chiếu:** `node tests/contract/run.mjs` (Node tham chiếu) rồi `--base <cổng Rust>` để so;
  `node platform-rust/scripts/kiem-tuyen-gateway.mjs` rà tuyến hỏng (mã thoát 1 nếu còn hỏng).

---

## 6. Trạng thái & việc tiếp theo (cập nhật 09/12/2026)

**Đã xong:**
- Nền tảng auth (Argon2id, phiên cookie `qtdh_sid`, CSRF `X-Requested-With: qtdh`) + RBAC.
- **Nền kiểm quyền 4 tầng**: per-request · data-scope phòng ban (`managed_dept_ids`) · vai trò qua
  nhóm (thành viên nhóm KHÔNG lên admin) · **sổ thực thể per-object** (admin không vượt quyền).
- **Gateway strangler-fig** (proxy route chưa port sang Node, tự tiêm danh tính `x-gateway-*`).
- **Đã port lõi 3 phân hệ:** `news` (Bảng tin), `tasks` (Công việc), `requests` (Đề xuất–Phê duyệt).
- Hệ thống thiết kế dùng chung: **`platform-rust/DESIGN.md`** (Swiss/Minimalism, phông Be Vietnam
  Pro, icon SVG, tokens CSS) — **mọi UI module phải theo**.
- Bộ **kiểm thử đối chiếu** `tests/contract/` (14 bộ, ~3.070 phép, 100% với Node).

**Phải làm NGAY trước khi port thêm (quyết định 09/12):**
1. Đổi lớp CSDL Rust sang **SQLite chung** + cầu nối sự kiện sang Node (`01-...` §3.3).
2. **Sửa 2 lỗi cổng** (nuốt tuyến / 405): bật phân hệ theo cụm, chỉ khi đã đủ tuyến + test 100% qua
   cổng (`01-...` §3.1).
3. Bổ sung đủ tuyến cho news/tasks/requests (Phụ lục A của `01-...`) rồi mới bật thật.

**Chỉ dẫn HCTH — KẾT HỢP TÍNH NĂNG LARK (Feishu):** khi port/thiết kế mỗi module, cân nhắc thêm ý
hay của Lark (chỉ **ý tưởng & UX pattern**, KHÔNG sao mã/thương hiệu): Approval (→ nâng cấp requests:
ủy quyền, CC/đồng-kính, rẽ nhánh động, nhắc hạn, duyệt nhanh trong thông báo, e-sign) · Messenger
(→ chat) · Docs/Wiki · Calendar+Meeting+Minutes (→ meetings) · Base bảng nhiều chiều (→ tables) ·
Attendance · Bot/Automation (→ automation) · Workplace (→ portal).

---

## 7. ⚠️ TRUY CẬP THẬT khi ĐỔI TÀI KHOẢN / ĐỔI MÁY (phần quan trọng)

**Tri thức** (file này + docs + repo) đi theo git nên ai clone repo cũng có. **Nhưng quyền truy cập
là riêng, KHÔNG nhét vào file được.** Một phiên AI / tài khoản mới muốn "chạy tiếp thật" cần thiết
lập các thứ sau (giá trị **không** ghi ở đây — chỉ ghi **vị trí**):

| Cần gì | Nằm ở đâu (máy hiện tại) | Để phiên/máy khác dùng |
|---|---|---|
| **Đọc/ghi NotebookLM** | Token lấy từ `gcloud auth application-default print-access-token` (đăng nhập Google của dự án; token **hết hạn 1h**) | Tài khoản Google khác **chỉ đọc được nếu notebook được chia sẻ cho tài khoản đó**; hoặc `gcloud` đăng nhập đúng tài khoản dự án trên máy đó. POST nguồn: header `Authorization: Bearer <token>` + `x-goog-user-project: notebooklm-banqlda`; gửi bằng `curl.exe --data-binary @file` (body UTF-8-no-BOM). |
| **Đẩy code (git push)** | Thông tin xác thực GitHub / PAT trong credential store của máy | Tài khoản/máy khác cần quyền ghi vào repo `PhongHCTHBanQLDABinhQuoi/CloneBase` (PAT hoặc được mời cộng tác). |
| **Mật khẩu admin app (dev)** | Đặt bằng liên kết một lần (`server/lien-ket-admin.js` hoặc `lien-ket-admin`), hoặc đặt trước biến `ADMIN_PASSWORD` | Không theo git. |
| **Mật khẩu DB / Redis (nếu bật)** | `platform-rust/.env` (gitignore) | Sao chép `.env` thủ công (ngoài git) hoặc tạo mới từ `.env.example`. Giai đoạn chuyển tiếp dùng SQLite nên thường chưa cần. |
| **Bộ nhớ Claude + skill `tri-thuc-tong-banqlda`** | `C:\Users\ADMIN\.claude\` (skills + projects/.../memory) | Gắn với cài đặt Claude trên máy này. Máy/tài khoản Claude khác: **không tự có**. Cách bù: dựa vào repo docs + NotebookLM (đã chứa nhật ký mọi phiên), hoặc sao chép thủ công thư mục `.claude` tương ứng. |

**Tóm lại cho người dùng:** để một AI/tài khoản khác "biết tuốt mà khỏi dạy lại", cần **(1)** cho nó
đọc repo (file này + docs) — đã đủ để hiểu việc; **(2)** nếu muốn nó **đọc NotebookLM** thì chia sẻ
notebook cho tài khoản đó hoặc đăng nhập `gcloud` đúng tài khoản dự án; **(3)** nếu muốn nó **push
code** thì cấp quyền repo. Không có cách nào "đăng nhập 1 phát là có hết secret" — đó là **chủ ý bảo
mật**, đúng lệnh thường trực §3.

---

## 8. "Mồi" dán vào phiên AI mới (copy-paste)

> Bạn là trợ lý kỹ thuật cho **HCTH** (Phòng HC-TH, Ban QLDA ĐTXD phường Bình Quới). Xưng "HCTH",
> trả lời tiếng Việt. Dự án: **CloneBase** — viết lại toàn bộ Base.vn (29 phân hệ) sang **Rust**
> (Axum) theo kiểu strangler-fig, tại `D:\code banqlda\CloneBase\platform-rust`. **Trước khi làm
> bất cứ gì, đọc theo thứ tự:** `BAT-DAU-CHO-AI.md` (gốc repo) → `platform-rust/docs/00-PHASE1-NEN-TANG.md`
> → `platform-rust/docs/01-BAN-GIAO-TU-NODE-DOT3.md` → `platform-rust/DESIGN.md`. Tuân thủ **lệnh
> thường trực bảo mật** ở §3 của BAT-DAU-CHO-AI.md (không đưa PII/token/secret lên Git/Google/NotebookLM;
> git pull trước khi sửa, commit+push sau; kiểm quyền 2 lớp, admin không vượt quyền per-object).
> Build/chạy qua `platform-rust/build.ps1`. Hỏi tôi module nào cần port tiếp — rồi làm theo **khuôn
> mẫu 5 bước** ở §5.

---

*Cập nhật lần cuối: 09/12/2026. Khi trạng thái đổi, cập nhật §6 và đẩy lên git.*
