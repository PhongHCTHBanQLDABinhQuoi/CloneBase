# HÀNG ĐỢI CÔNG VIỆC — CloneBase (tự vận hành nhiều AI song song)

> Đây là **nguồn sự thật** để các AI tự lấy việc tiếp theo **mà không cần hỏi ai**. Mỗi AI làm theo
> **lane (làn)** của mình, xong một việc thì theo **GIAO THỨC XONG VIỆC** (bên dưới) rồi tự lấy việc
> kế tiếp trong lane đó. Cập nhật 10/12/2026.

## 🔗 TÍCH HỢP CỔNG — trạng thái 10/12 + CHIA VIỆC
Chạy thử tích hợp toàn cảnh trên `app.db` thật (HCTH yêu cầu "ghép module đã làm cho coi"):
- ✅ **Gateway Rust `:8080` sống** — landing `/` + trang login `/app` render đúng; `/health`=200.
- ✅ **Đăng nhập + Bảng tin (news) chạy NATIVE Rust** — `/api/news` yêu cầu phiên (401 khi chưa đăng nhập),
  mount theo `PORTED_MODULES=news`. Đây là module đầu chạy thuần Rust end-to-end trên db dùng chung.
- ⛔ **Strangler proxy sang Node ĐANG KẸT** — chạy `PORT=8081 node server/index.js` thất bại:
  migration lõi Node `ADD COLUMN manager_id` **trùng cột** (migration Rust `0001_node_core` đã thêm vào
  `app.db`). Đây là việc **đối soát schema Node↔Rust trên DB THẬT + mã lõi Node** → KHÔNG tự sửa dưới sức
  ép (lệnh thường trực). ⇒ tasks/requests (và 27 module còn lại qua proxy) **chưa coi được** cho tới khi
  chọn 1 trong 2 hướng dưới.
- ℹ️ `tasks.rs`/`requests.rs` hiện có nhưng **SQL kiểu PostgreSQL** (`$n`, `to_char`, `::timestamptz`) +
  **chưa có migration** → `mod` còn comment, chưa mount.

**CHIA VIỆC (10/12):**
- **Lane Nền (phiên này)** — nhận **re-anchor tasks + requests về SQLite + wiring main.rs + bật** (UI đã sẵn
  trong `demo.html`). Đây là đường AN TOÀN, thuần Rust, không đụng db Node. ⇒ sẽ có 3 module native để coi.
- **Lane Module (clonebase-d2)** — **KHÔNG đụng** `tasks.rs`/`requests.rs`/`main.rs` (Nền đang làm); cứ chạy
  tiếp meetings → booking → goals → … như brief.
- **Lane Thiết kế (Antigravity)** — D1–D14 xong (51/51 mockup); áp quy tắc sinh việc / hỗ trợ mockup module mới.
- **QUYẾT ĐỊNH HCTH:** muốn coi NGAY toàn bộ 29 module qua proxy Node thì phải **đối soát migration Node↔Rust**
  trên `app.db` (đụng lõi Node + db thật) — cần HCTH đồng ý; hoặc đi đường **native từng module** (an toàn hơn,
  chậm hơn) như Nền đang làm.

## GIAO THỨC XONG VIỆC (DONE) — làm đúng thứ tự, KHÔNG chờ người
Mỗi khi hoàn thành một mục trong lane của bạn:
1. **Kiểm thử đạt** mục đó (build OK; nếu là module: `tests/contract/<m>` chạy — xem gate bên dưới).
2. **Commit** (danh tính repo-local đã cấu hình) + ghi rõ việc đã làm.
3. **Đồng bộ:** `git fetch && git rebase origin/main` nhánh của bạn, rồi **push nhánh**.
4. **Ghi tri thức (KHO CHÍNH = git + Obsidian).** Tạo/cập nhật 1 file `.md` non-PII tóm tắt kiến trúc/
   nghiệp vụ việc vừa làm (đặt trong `platform-rust/docs/` hoặc vault Obsidian). **NotebookLM nay chỉ
   BEST-EFFORT, KHÔNG bắt buộc:** notebook đã đầy **50 nguồn** (trần mỗi notebook) nên đẩy lẻ trả lỗi 400;
   `day-notebooklm.ps1` đã sửa để **chỉ cảnh báo rồi tiếp tục** (không làm khựng vòng lặp). Tri thức được
   **gom tự động mỗi ngày** về 1 file tổng `platform-rust/docs/TRI-THUC-TONG-HOP.md` bằng
   `scripts\tong-hop-tri-thuc.ps1` (Task Scheduler 23:30, gom từ Obsidian + docs). ⇒ **TUYỆT ĐỐI không
   dừng vì NotebookLM.** (Dọn/gộp 50 nguồn để bật lại NotebookLM: việc thủ công của HCTH trên web.)
5. **Cập nhật backlog:** đánh dấu `[x]` mục vừa xong **trong lane của bạn**, ghi commit; đánh dấu
   `[~] (đang làm — <tên AI>)` cho mục kế tiếp bạn vừa nhận. **Chỉ sửa mục trong lane của mình.**
6. **Hợp nhất khi đạt gate** (xem từng lane) rồi **tự lấy mục kế tiếp** và làm tiếp — lặp lại.
   🔁 **CHẠY LIÊN TỤC TỚI HẾT LIMIT:** làm hết mục này sang mục khác, KHÔNG đợi người giao, cho đến khi
   (a) hết mục trong lane → mở rộng theo **quy tắc sinh việc** cuối lane (hoặc tự sinh mục mới cùng khuôn
   mẫu); (b) chạm **ranh giới bảo mật / hành động không đảo ngược** → ghi chú, để người quyết; hoặc
   (c) **hết hạn mức dùng (usage limit)** của chính phiên. **NotebookLM đầy/lỗi, hoặc 1 mục vướng, KHÔNG
   phải lý do dừng** — ghi `[~ treo: lý do]` rồi **sang mục kế**. Không bịa, không đoán.

**Quy tắc chống va chạm:** mỗi lane một nhánh + worktree riêng; chỉ AI chính (lane Nền) sửa file lõi
dùng chung (`main.rs`, `proxy.rs`, `auth.rs`, core, `Cargo.toml`, `DESIGN.md`, `demo.html`). Lane khác
cần đổi file chung → để trong nhánh mình + ghi vào backlog cho lane Nền gộp.

---

## LANE A — NỀN (AI chính, nhánh `nen/sqlite-cong`)
Gate hợp nhất: build OK + không phá route lõi. Sở hữu file lõi dùng chung.
- [x] Gating `PORTED_MODULES` ở gateway (commit `7204e3f`, đã vào main `cbeb08e`).
- [x] Chiến lược chuyển SQLite (neo theo lược đồ Node) — `platform-rust/docs/02-CHUYEN-SQLITE.md`.
- [x] **A1** — Plumbing SQLite (Cargo `sqlite` + `db.rs` SqlitePool WAL/busy_timeout + `lib.rs` alias +
      tạm tắt module) — **core biên dịch OK**, commit `17865a9` (nhánh `nen/sqlite-cong`).
- [x] **A2** — Core SQL theo lược đồ Node (seed/bootstrap/auth/rbac/scope + migration `0001_node_core`,
      phiên khớp `sessions.id`=sha256(token), giờ địa phương). **ĐÃ KIỂM THẬT:** gateway chạy trên
      `app.db`, đăng nhập admin (`perms:["*"]`), `/api/auth/me` + `/_platform/users` OK. Commit `c231575`
      **đã vào main**. (Redis thành tùy chọn; `platform-migrate` PG nghỉ hưu.)
      ✅ **MỞ KHÓA LANE B:** rebase `origin/main`, `.\build.ps1 run -p platform-web` (cổng 8080 chạy trên
      `../data/app.db`), rồi test module qua cổng + merge theo mẻ.
- [x] **A3** — Cầu nối sự kiện Rust→Node. `events.rs` (fire-and-forget POST `/_internal/events` + secret),
      tuyến Node `server/core/internal-events.js` (chỉ loopback + `INTERNAL_EVENT_SECRET`, timingSafeEqual
      → `ctx.events.emit`), proxy **chặn `/_internal/*`** (404). **ĐÃ KIỂM:** 2 unit test Rust + 7 test Node
      đạt; gateway boot OK + `/_internal`→404, route thường→502. Commit `d2de326` **đã vào main**.
      ⚠️ **Kèm vá lỗi chặn boot:** `0001_node_core.sql` bị autocrlf→CRLF làm lệch checksum sqlx ("migration 1
      has been modified") — đã đưa LF + thêm `.gitattributes` (*.sql=LF). **Gateway lại boot được trên app.db.**
- ➡️ **NỀN TẠM CHUYỂN SANG LANDING PAGE** (HCTH giao 09/12): dựng landing page public 3D cao cấp (xem mục
      cuối Lane A). Các việc Nền còn lại (A4 + fold DESIGN) **giao Lane B** — xem dưới.
- [~] **A4 — news XONG (Nền 09/12); tasks + requests → TERMINAL** — `news` đã port đủ + bật + đẩy
      `origin/main` (`75c2467`): `migrations/0002_news.sql` (mirror schema Node), `news.rs` dialect SQLite,
      mount theo `PORTED_MODULES=news`, smoke-test 9 endpoint qua cổng = 200, bảng + quyền news đã có trong
      `app.db`. **DÙNG news LÀM MẪU** (news.rs + 0002_news.sql + wiring trong main.rs) để port tiếp.
      → **Terminal là người port CHÍNH**: làm **tasks → requests** rồi phần còn lại Lane B. Trước khi sửa
      `main.rs`/migration phải **rebase `origin/main`** (lấy commit news). Nền lùi ra làm việc khác.
- [x] **Fold DESIGN.md (Nền — XONG 09/12)** — đã gom token/thành phần Antigravity từ
      `docs/lark/00-design-system.md` vào `DESIGN.md`: thêm §2.1 Dark Mode (`[data-theme="dark"]`),
      §5.1 Danh mục thành phần (`.timeline`, `.parallel-branches`, `.delegation-banner`, app-shell,
      flow-canvas, bitable, kanban, wiki, kpi, slot-mask…), 9 token (`--brand-ink`, `--focus-ring`,
      `--accent-hover`…) và `.table-wrap` vào checklist. DESIGN.md giữ nguyên 100% token gốc.
- [x] **Landing page public (Nền — XONG 09/12)** — trang chủ `/` kiểu công ty công nghệ: hero 3D Three.js
      (skyline neon + bloom + phản chiếu), GSAP reveal + đếm số, Lenis cuộn mượt, thẻ nghiêng 3D + nút nam châm,
      marquee 29 phân hệ; guard no-js + `prefers-reduced-motion`; theo DESIGN.md (navy/sky, Be Vietnam Pro,
      Lucide). `platform-rust/landing.html` phục vụ ở `/` (demo cũ dời `/app`). Commit `3daa77f` (bản sịn) +
      `a3313a6` (sửa giựt cuộn: gỡ xung đột `scroll-behavior`↔Lenis + bỏ will-change/mix-blend thừa).
      **Nâng cấp thêm 09/12 (Nền, append-only, không đè Antigravity):** `9dfc96c` nav scroll-spy + scroll-padding;
      `0486012` favicon SVG + theme-color/OG/Twitter meta + phím tắt `/`·`Ctrl+K` + nút lên-đầu-trang;
      `a94f412` count-up KPI 94.2% + seam sáng↔tối mục Bảo mật + sửa a11y h1; `ed0e32e` JSON-LD + audit mobile 375px (đạt).

## LANE B — MODULE (Claude terminal, nhánh `module/<tên>` — mỗi module 1 nhánh)
> 🚦 **VIẾT TRƯỚC — KHÔNG DỪNG CHỜ NỀN.** Lane B không chờ A2. Với mỗi module: đọc schema Node ở
> `server/modules/<module>/`, viết service **dialect SQLite** (`?` thay `$n`, mảng→`IN (?,…)`, lấy i64),
> `cargo build -p platform-web` **sạch** là XONG phần viết → commit + push nhánh `module/<tên>` →
> NotebookLM → **sang module kế ngay**. Việc chạy `tests/contract/<m>` qua cổng + merge vào main gom theo
> **mẻ** NGAY SAU khi Nền báo A2 xong. Nhờ vậy lúc nền sẵn sàng đã có sẵn nhiều module để test+merge loạt.
> Gate merge (khi tới mẻ): `tests/contract/<module>` **100% qua cổng** + `kiem-tuyen-gateway.mjs` sạch.
> 🔁 **KHÔNG DỪNG:** nếu 1 module vướng (schema phức tạp/đụng nền chưa sẵn) → ghi `[~ treo: lý do]` và
> **sang module kế ngay**. Hết danh sách → quay lại mục treo, rồi mở rộng phần "đợt sau" của từng module
> đã port (nhãn/trường tùy chỉnh/phụ thuộc/SLA/thông báo…). Chạy tới hết usage limit.

Thứ tự viết (non-PII trước, PII-nặng CUỐI) — làm liên tục từ trên xuống:
- [~] **requests — LÕI ĐỌC đã port (09/12, Terminal):** `requests_core.rs` (SQLite, bảng `req_*`): phạm vi xem 2 lớp + ủy quyền (`dl_delegations`),
      `GET /api/requests` (+ bộ lọc, 9 phạm vi), `/counts`, `POST /{id}/star`; 2 test xanh; kiểm tuyến sạch. Contract `requests-workflow` qua cổng = **140/150, y hệt
      Node thuần** (10 ca lỗi nền do môi trường: mật khẩu ký số/quyền quản lý quy trình — không do Rust). Tuyến còn lại (tạo/gửi/duyệt/từ chối/trả lại/chuyển tiếp, loại,
      SLA, bộ đếm, nhãn, liên kết, in, ký, xuất tệp) **chuyển Node**. NỢ: động cơ luồng duyệt. `requests.rs` PG cũ → `requests.rs.pg-draft` (tham khảo).
- [x] **tasks + meetings + booking — ĐẠT GATE (09/12, Terminal/Lane B):** `PORTED_MODULES=tasks` → `tests/contract/tasks` **217/217**;
      `PORTED_MODULES=meetings,booking,tasks` → `tests/contract/meetings-booking` **134/134**; `kiem-tuyen-gateway.mjs meetings booking tasks` **sạch**.
      Cách làm: lõi + route Rust; tính năng ext chưa port (nhãn, trường tùy chỉnh, phụ thuộc, Gantt, nhập/xuất, series, mẫu .docx, thống kê,
      gửi thư) **chuyển Node** (cổng `ext_gate` trong `tasks/http.rs`, proxy theo tuyến/`format=`). NỢ port dần: xem đầu `tasks.rs`, `meetings/ext.rs`, `booking.rs`.
- [x] **meetings** (Cuộc họp) — VIẾT XONG lõi + động cơ quy tắc lặp (commit `f383f83`,`7e64c70`; 19 test xanh). **NỢ còn lại:** series (sinh lần họp, CRUD, tác vụ ngày), ext.js đợt 3, assign, xlsx, chặn trùng booking, nối main.rs — xem `MEETINGS-GHI-CHU-TICH-HOP.md`.
- [x] **booking** (Đặt phòng/tài nguyên) — VIẾT XONG lõi (nhánh `module/booking`, 6 test xanh). NỢ: batch/rules CRUD/pickup/đổi tài nguyên/nhắc — xem `BOOKING-GHI-CHU-TICH-HOP.md`.
- [~] **A4/news** — `news.rs` đã chuyển SQLite + nối gateway (commit `bad1c95`, build sạch). Contract
      `news-drive-chat` qua cổng: **0 đạt** — hình dạng phản hồi Rust (`{posts}`, mảng chuyên mục thiếu…) KHÁC
      Node (`{items,total}`, `review{}`, `PUT categories/{id}`, tab/lọc, duyệt bài…); test dùng ~218 lệnh gọi.
      → cần viết lại news.rs bám đúng Node `index.js/extra.js/inside.js` (~2.900 dòng) chứ không vá. Chưa bật vào `PORTED_MODULES`.
- [x] **goals** (Mục tiêu/OKR) — **ĐẠT GATE (09/12):** `tests/contract/kpi-goals` **145/145** qua cổng Rust (`PORTED_MODULES=goals`, Node cổng 8081, DB trống) + `kiem-tuyen-gateway.mjs goals` sạch. Rust xử lý meta/kỳ/mục tiêu/KR/check-in; ext (scoreboard, export, import, viewers, review, lock) và liên kết việc **proxy sang Node** (tường minh trong `main.rs`). Nhánh `module/meetings` (commit sau `8ff9d29`). Chưa merge main vì nhánh còn chứa news/meetings/booking chưa đạt gate (đều bị tắt mặc định) — Nền/HCTH quyết cắt riêng. NỢ: thông báo/audit, đăng ký entity, port ext.
- [x] **assets** (Tài sản) — ĐẠT GATE (10/12): `assets.rs` lõi + `assets_http/moves/audits/reports.rs` (danh mục, sổ, ghi sổ, biến động, kiểm kê, báo cáo, hao mòn + chốt, QR svg/tem, tài sản của tôi). Contract `tests/contract/assets` 143/143 qua cổng Rust (và Node), kiểm tuyến sạch (53/55 tuyến Rust). Chuyển Node: nhập CSV (`/import`, `/import/template`), xuất `format=csv|xlsx`, QR `format=png`. Sửa lỗi Node: `GET /api/assets/moves` 500 với người không quản lý (thừa dấu "(" trong visibleWhere). Thông báo ghi bảng `notifications` (chưa đẩy SSE).
- [x] **tables** (Bảng dữ liệu) — ĐẠT GATE (10/12): `tables_svc/http/formula.rs`; `tests/contract/tables-automation` 247/247 qua cổng Rust (`PORTED_MODULES=tables`, automation do Node), kiểm tuyến sạch. Chuyển Node: `PUT /settings`, xuất/đọc Excel, biểu mẫu công khai. `/api/auth/me` proxy sang Node (giao diện cần `{user,nav}`) — Nền lưu ý khi gộp `main.rs`. Cần `INTERNAL_EVENT_SECRET` ở cả hai tiến trình để automation nhận sự kiện.
- [~ treo: bộ máy luật nghe bus sự kiện trong tiến trình Node; port sau cùng, khi nguồn sự kiện đã ở Rust] **automation** (Liên kết tự động/bot)
- [ ] **workflow** (Quy trình)
- [x] **delegation** (Ủy quyền) — ĐẠT GATE (10/12): `delegation.rs`, `tests/contract/delegation` 32/32 trên Node và cổng Rust, kiểm tuyến sạch (6/6). Xuất CSV/XLSX, nhắc hiệu lực, thẻ tổng quan, `ctx.delegation` vẫn do Node.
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
- [x] **drive + esign** (tệp + ký số) — đặc tả + mockup
> 🚦 **CÒN VIỆC — KHÔNG DỪNG. Làm tiếp hàng đợi dưới (thiết kế gần như vô tận, cứ xuống từng mục):**
- [x] **kpi + dashboard** (theo dõi OKR + bảng điều khiển kiểu Lark) — đặc tả + mockup
- [x] **onboarding + training + recruit** (nhập môn / đào tạo / tuyển dụng kiểu Lark) — đặc tả + mockup
- [x] **00-design-system.md** — GOM mọi token/thành phần dùng lại từ toàn bộ mockup thành 1 hệ thống
      thiết kế chung (màu, chữ, nút, thẻ, `.timeline`, `.parallel-branches`…) để Nền fold vào DESIGN.md.
- [x] **Trạng thái rỗng / lỗi / mobile** cho các mockup đã có (empty-state, error, bố cục ≤768px).
- [x] **Vỏ UI non-PII cho module dân/nhân sự** (hrm · payroll · citizen · gpmb · ipm) — CHỈ bố cục +
      nhãn + ô giả lập **KHÔNG dữ liệu thật, KHÔNG PII** (tuân thủ lệnh thường trực Antigravity). (hoàn tất đợt 1 Lane C — Antigravity)

### 🚦 LANE C — HÀNG ĐỢI MỞ RỘNG (SÂU, GẦN VÔ TẬN — làm liên tục tới hết limit)
Vẫn CHỈ `platform-rust/docs/lark/*.md` + `platform-rust/mockups/*.html`, non-PII, tự merge. Đi từ trên
xuống; mỗi mục xong → DONE protocol → mục kế. Hết thì áp **quy tắc sinh việc** ở cuối. Dùng kỹ năng
`k-ui-ux` + DESIGN.md (app shell, token, icon Lucide, KHÔNG emoji).

**D1 — Bộ màn hình ĐẦY ĐỦ cho TỪNG module.** Mỗi module 1 mockup đủ trạng thái: danh sách + bộ lọc/sắp
xếp · chi tiết · form tạo/sửa · rỗng · lỗi · loading skeleton · mobile ≤768px · (nếu có duyệt) thẻ duyệt
nhanh mobile kiểu Lark. Thứ tự:
- [x] news · [x] tasks · [x] requests · [x] meetings · [x] booking · [x] goals · [x] assets · [x] tables
- [x] automation · [x] workflow · [x] delegation · [x] timeoff · [x] attendance · [x] drive · [x] esign
- [x] chat · [x] kpi · [x] dashboard · [x] portal · [x] onboarding · [x] training · [x] recruit · [x] docs
- [x] *(vỏ non-PII, KHÔNG dữ liệu thật)* hrm · payroll · citizen · gpmb · ipm

- [x] **D2 — Thư viện thành phần (component gallery).** 1 mockup liệt kê MỌI biến thể: nút (chính/phụ/ghost/ok/
warn/danger/disabled/loading) · input/select/textarea/checkbox/radio/switch · bảng (sort, phân trang, chọn
hàng) · chip/badge · tabs · modal · drawer · tooltip · toast · breadcrumb · stepper · pagination · avatar ·
progress. Ghi token dùng cho mỗi cái (để Nền fold vào DESIGN.md). (`d2-component-gallery`)

- [x] **D3 — Mẫu Lark nâng cao** (nguồn cảm hứng Lark, KHÔNG sao chép thương hiệu): thẻ duyệt mobile + nút duyệt
nhanh trong thông báo · @mention + thread chat · kanban/lịch/gallery view cho tables · Gantt/timeline cho
tasks · bộ lọc nâng cao (điều kiện lồng) · command palette (lệnh nhanh). (`d3-lark-patterns`)

- [x] **D4 — Dark mode** cho design-system + áp cho toàn bộ 42 mockup (biến thể `[data-theme="dark"]` + nút Sáng/Tối, kiểm tương phản ≥4.5:1). (`d4-dark-mode`)

- [x] **D5 — Trang đăng nhập + first-run onboarding** (CHỈ UI, không auth thật, không dữ liệu). (`d5-login-onboarding`)

- [x] **D6 — Icon set kiểu Lucide** chuẩn hóa cho mọi module (1 file sprite SVG + bảng tên icon→module). (`d6-icons-sprite`)

- [x] **D7 — Rà soát khả dụng (accessibility)**: duyệt lại mọi mockup, ghi chú & sửa contrast/focus-ring/aria/
touch 44px theo k-ui-ux; xuất `docs/lark/AY-accessibility.md`. (42/42 mockup đạt chuẩn; đã tách đủ vỏ non-PII 1-1 `hrm/payroll/citizen/gpmb/ipm.html` và hoàn thiện bản fold trong `00-design-system.md`)

### 🆕 LANE C — ĐỢT 2 (HCTH giao 09/12; vẫn CHỈ `docs/lark/` + `mockups/`, non-PII, tự merge)
Làm từ trên xuống, mỗi mục xong theo GIAO THỨC XONG VIỆC. Kết quả phục vụ trực tiếp Lane B đang port.
- [ ] **D8 — Mẫu IN theo Nghị định 30/2020** (HTML in A4, `@media print`, KHÔNG dữ liệu thật): giấy mời (GM),
      biên bản họp (BB), thông báo kết luận (TB), công văn, tờ trình — khớp trường Node `meetings/ext.js`
      (`printData`: quốc hiệu, cơ quan, số/ký hiệu, trích yếu, nơi nhận, chữ ký TL/KT). File `mockups/d8-in-nd30-*.html`
      + `docs/lark/d8-mau-in-nd30.md` (danh sách placeholder để Lane B ghép).
- [ ] **D9 — Mẫu thông báo & email** (giao diện chuông thông báo, hộp thư thông báo, mẫu email HTML giấy mời họp /
      nhắc hạn / duyệt đề xuất / xác nhận đặt phòng): chỉ nhãn + placeholder `{{...}}`. `mockups/d9-thong-bao.html`.
- [ ] **D10 — Luồng người dùng xuyên module (click-through tĩnh)**: 1 trang liên kết các mockup theo kịch bản
      (đặt phòng → họp → kết luận → giao việc → báo cáo; đề xuất → ủy quyền → duyệt → ký). Kèm sơ đồ luồng
      (Mermaid trong md). `docs/lark/d10-luong-xuyen-module.md`.
- [ ] **D11 — Vi chữ (microcopy) tiếng Việt thống nhất**: bảng thuật ngữ, thông điệp lỗi/xác nhận/rỗng chuẩn
      cho toàn bộ module (dùng skill `design:ux-copy`). `docs/lark/d11-vi-chu.md`.
- [ ] **D12 — Kịch bản kiểm thử nghiệm thu (UAT) theo module non-PII** (news, tasks, requests, meetings, booking,
      goals, assets, tables, automation, workflow): bảng bước–kết quả mong đợi, KHÔNG dữ liệu thật; Lane B dùng
      đối chiếu với `tests/contract`. `docs/lark/uat/<module>.md`.
- [ ] **D13 — Minh họa trạng thái rỗng (SVG)** theo bộ icon D6 cho mọi module; **D14 — kiểm tra responsive** 360/768/1280
      cho các mockup D1 và ghi lỗi vào `AY-responsive.md`.
- [ ] **D15 — Đặc tả hình dạng API (chỉ markdown, từ mô tả công khai của module non-PII)**: với goals, assets, tables,
      automation, workflow: bảng "màn hình ↔ API cần" (đường dẫn, phương thức, trường vào/ra dự kiến, mã lỗi) để Lane B
      đối chiếu. `docs/lark/d15-api-<module>.md`. KHÔNG đọc mã `.rs`/`.js`, chỉ dựa mockup + đặc tả Lark đã có.
- [ ] **D16 — Màn hình còn thiếu của goals**: chi tiết mục tiêu (cây căn chỉnh, KR, check-in, lịch sử), bảng điểm đánh giá,
      nhập/xuất Excel — `mockups/d16-goals-*.html` (6 trạng thái + mobile).
- [ ] **D17 — Trang quản trị phân quyền dạng VỎ** (ma trận vai trò × quyền, chỉ nhãn giả, KHÔNG dữ liệu/PII, KHÔNG logic auth).
- ⛔ Vẫn KHÔNG chạm: `.rs`, `main.rs`, auth/rbac, hrm/payroll/citizen/gpmb, PII, `.env`, `data/`.

**QUY TẮC SINH VIỆC (khi hết D1–D7):** còn module nào chưa đủ bộ màn hình D1 → làm tiếp; rồi bổ sung biến
thể/trạng thái còn thiếu. Thiết kế là vô hạn — **KHÔNG dừng trừ khi hết usage limit.**

---

## 🆕 BACKLOG MỞ RỘNG (giao thêm 09/12 — để không lane nào đứng chờ)

### LANE C — D8→D14 (Antigravity đã xong D1–D7; đây là hàng đợi MỚI; vẫn CHỈ `docs/lark/*.md` + `mockups/*.html`, non-PII, tự merge)
- [x] **D8 — Đặc tả chuyển động (motion spec)**: micro-interaction, transition vào/ra, skeleton loading, thời lượng toast, chuyển trang; kèm 1 mockup demo. Dùng GSAP preset trong k-ui-ux. (`d8-motion-spec`)
- [x] **D9 — Biến thể landing/marketing**: 2–3 hướng hero + khối section thay thế cho trang public (bổ trợ `landing.html` của Nền) — đặc tả + mockup, KHÔNG sao chép thương hiệu. (`d9-landing-variants`)
- [x] **D10 — Mẫu thông báo & email** (in-app + email HTML, non-PII): yêu cầu duyệt, nhắc hạn, bản tổng hợp ngày — mockup + token. (`d10-notification-templates`)
- [x] **D11 — Bố cục in / báo cáo**: bản in văn thư NĐ30, báo cáo KPI, biên bản họp — mockup + CSS `@media print`. (`d11-print-layouts`)
- [x] **D12 — Bộ biểu đồ (data-viz)**: chọn loại biểu đồ cho từng dashboard, token màu biểu đồ, bảng màu tiếp cận — đặc tả + gallery mockup. (`d12-dataviz`)
- [x] **D13 — App-shell di động**: bottom-nav ≤5, điều hướng mobile, safe-area, cử chỉ — đặc tả + mockup. (`d13-mobile-shell`)
- [x] **D14 — Minh hoạ empty-state & tour onboarding** (SVG non-brand) — mockup. (`d14-illustration-tour` · tổng cộng 51/51 mockup đạt kiểm tra A11y & DESIGN.md)
> Hết D14 → áp QUY TẮC SINH VIỆC. **KHÔNG dừng tới hết usage limit.**

### LANE B — mở rộng (sau/song song danh sách module)
- [ ] Mỗi module đã merge: **phát sự kiện qua cầu A3** (`events.emit`) tại create/update/delete để Node automation nhận.
- [ ] Viết `tests/contract/<module>` còn thiếu + `kiem-tuyen-gateway.mjs` sạch trước khi thêm vào `PORTED_MODULES`.
- [ ] "Đợt sau" mỗi module: nhãn/trường tùy chỉnh, phụ thuộc, SLA, bộ lọc nâng cao (theo mẫu Lark D3).
> KHÔNG dừng: hết việc trên → quay lại mục `[~ treo]`, rồi sinh việc theo khuôn mẫu. Chạy tới hết usage limit.

## GHI CHÚ CHO LANE NỀN (clonebase-d2, 10/12)
- ⚠️ **Đừng re-anchor `tasks` lại từ đầu:** nhánh `module/meetings` đã chuyển `tasks.rs` + `tasks/http.rs` sang SQLite,
  `tests/contract/tasks` 217/217 qua cổng. `requests` có `requests_core.rs` (bản nháp PG đổi tên `requests.rs.pg-draft`),
  chưa đạt gate. Nên lấy từ nhánh này trước khi sửa.
- `main.rs` trên nhánh đã mount meetings/booking/goals/assets/tables/delegation + `/api/auth/me` proxy Node. Từ nay
  clonebase-d2 không sửa thêm `tasks.rs`, `requests.rs`, `main.rs`; module mới chỉ ghi yêu cầu mount ở mục này.
- Lỗi `ADD COLUMN manager_id` trùng cột: gate của lane Module khởi động **Node trước** (tạo `app.db`), rồi mới gateway
  Rust, trên CSDL thử trống — không gặp lỗi này. Với `app.db` thật vẫn cần HCTH quyết.
