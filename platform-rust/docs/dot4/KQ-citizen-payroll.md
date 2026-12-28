# Đợt 4 — lane 5: `citizen` + `payroll` qua cổng Rust

Đo ngày 28/12/2026, worktree `CloneBase-g5`, nhánh `gate/citizen-payroll`, cổng riêng
**8419 (Node) / 8420 (Rust)**. Không lần chạy nào chạm cổng 8080/8081 hay `data/app.db` thật —
mỗi lần gọi script tạo một CSDL tạm mới.

> **Quy tắc PII của lane này:** tài liệu chỉ ghi **mã HTTP, tên tuyến, tên trường, số lượng**.
> Không có một giá trị dữ liệu nào (họ tên, số căn cước, địa chỉ, nội dung đơn, số tiền lương) —
> kho này công khai trên GitHub.

Lệnh đo (đúng như đã chạy, mỗi bộ một lượt riêng):

```
.\scripts\gate-mod.ps1 -Suites citizen -NodePort 8419 -RustPort 8420 -Repo "D:\code banqlda\CloneBase-g5"
.\scripts\gate-mod.ps1 -Suites citizen -NodePort 8419 -RustPort 8420 -Repo "D:\code banqlda\CloneBase-g5" -NodeControl
.\scripts\gate-mod.ps1 -Suites payroll -NodePort 8419 -RustPort 8420 -Repo "D:\code banqlda\CloneBase-g5"
.\scripts\gate-mod.ps1 -Suites payroll -NodePort 8419 -RustPort 8420 -Repo "D:\code banqlda\CloneBase-g5" -NodeControl
```

## 1. Số thật

| Bộ | Node (đối chiếu) | Rust — như trên `main` | Rust — sau khi vá (4 lượt, 2 trước + 2 sau bản vá `UPLOAD_DIR`) |
|---|---|---|---|
| `citizen` | **206 đạt / 0 lỗi** (5,0 s) | **0 / 0 — chết, mã 1** | **206 / 0** × 4 (15,2 s · 15,6 s · 16,5 s · 16,9 s) |
| `payroll` | **150 / 0** (2,9 s) | **0 / 0 — chết, mã 1** | **150 / 0** × 4 (10,8 s · 14,9 s · 17,2 s · 14,0 s) |

Đạt chỉ tiêu: `citizen` 206/0 và `payroll` 150/0 qua cổng Rust, khớp Node **từng ca**. Chạy lại ra
đúng con số, không phải may một lần.

Mốc trung gian đáng ghi: sau khi vá **riêng** hình dạng phản hồi đăng nhập (chưa vá CSRF),
`citizen` ra **205 đạt / 1 lỗi** — đúng một ca lệch thật lộ ra, mục 3 dưới đây.

### Đã đo lại sau bản vá `UPLOAD_DIR` của lane 6

Hai lượt đầu của mỗi bộ chạy bằng `gate-mod.ps1` **chưa có** bản vá `UPLOAD_DIR` (lane 6 bắt được sau
đó; xem mục cảnh báo đầu `BAN-DO-CONG.md`). Vì vậy lane này **đo lại cả hai bộ hai lượt nữa** bằng
script đã vá: **ra đúng cùng con số** — `citizen` 206/0, `payroll` 150/0. Kết luận không đổi.

Dấu vết đã dọn: hai lượt đầu (script cũ) ghi **9 tệp thử** vào `CloneBase-g5\data\uploads` — thư mục
của **worktree này**, không phải `data/` của kho chính, và nó mới được chính lượt đo đó tạo ra lúc
23:27 (trước đó không có tệp nào). Đã xoá 9 tệp đó, thư mục trở lại đúng trạng thái trước khi đo.
Hai lượt sau (script đã vá) ghi vào `$tmp\uploads` như thiết kế — `data/uploads` không sinh thêm tệp
nào. Cơ sở dữ liệu thật không bị chạm ở bất kỳ lượt nào.

`payroll` bỏ qua hai bước `unit.js` và `sources-unit.js` ở cả hai bên (`suite.json` khai `local: true`,
`run.mjs` chỉ chạy chúng khi runner tự dựng máy chủ). Nên 150 là con số so sánh được, không phải
con số bị cắt bớt.

## 2. Vì sao kịch bản chết — nói bằng lời

**Một nguyên nhân duy nhất cho CẢ HAI bộ**, và nó không nằm trong `citizen`/`payroll`:

`POST /api/auth/login` của bản Rust (`crates/platform-web/src/auth.rs`) trả một đối tượng **phẳng**:

```
{ id, username, full_name, title, is_admin, perms, must_change_password }
```

Bản Node (`server/core/routes.js:94`) trả **bọc trong khoá `user`**: `{ user: publicUser(user), nav }`.
`GET /api/auth/me` lệch y hệt: Rust phẳng (có thêm `nav` ở mức ngoài cùng), Node là `{ user, nav }`.

Hai bộ của lane này đều có hàm `login()` riêng, không dùng `lib/env.cjs`:

- `tests/contract/citizen/api-test.mjs:35` — `if (r.data.user && r.data.user.must_change_password)`
- `tests/contract/payroll/lib.js:26` — `if (j.user.must_change_password)`

Qua cổng Rust `r.data.user` là `undefined`, nên:

1. `payroll/lib.js:26` ném `TypeError` **ngay lần đăng nhập đầu tiên** → `smoke.js` thoát mã 1 trước
   khi in được ca nào. Đó là toàn bộ nội dung của ô "chết (`smoke.js` mã 1)" trong `BAN-DO-CONG.md`.
2. `citizen/api-test.mjs` không ném ở dòng 35 (nó kiểm `r.data.user &&` trước), nhưng **không ai đổi
   mật khẩu**, nên tài khoản còn `must_change_password = 1`. Cổng chung của Node
   (`server/core/auth.js:207`) và lớp `gate` tương ứng của Rust (`citizen/mod.rs:1241`) trả
   **403 `MUST_CHANGE_PASSWORD`** cho mọi tuyến `/api/*` ngoài `/api/auth/*`. Vì vậy
   `GET /api/citizen/meta` trả `{error, details}` thay vì `{perms, …}`, và dòng 79
   (`mo.perms.receive`) ném `TypeError: Cannot read properties of undefined (reading 'receive')`.
   Đo được: vết ngăn xếp in đúng `api-test.mjs:79`.
3. Dù qua được chỗ đó thì `c.user = r.data.user` cũng là `undefined`, mà bộ `citizen` dùng
   `officer.user.id`, `leader.user.id`, `handler.user.id` ở hàng chục ca sau.

**Đây là lỗi của bản port, không phải lỗi của bộ kiểm.** Bộ kiểm đòi đúng hợp đồng mà Node đang phục vụ.

### Vì sao 15/12 báo "GATE citizen đạt 206/206" mà nay lại chết

`HANG-DOI.md:475` và `platform-rust/docs/MODULE-CITIZEN.md` ghi `tests/contract/citizen` **206/206 qua
gateway Rust** ngày 15/12. Con số đó **không sai**, và lệch hình dạng cũng **không phải mới sinh ra**:
`git log -S` cho thấy phản hồi phẳng của `login` có từ commit nền `24f07c3` (08/12) và **chưa bao giờ**
có khoá `user`. Lý do hai chuyện cùng đúng nằm ngay trong `MODULE-CITIZEN.md` mục "Kiểm thử":

> Cách chạy qua gateway trên DB do Node tạo vẫn cần 2 đường vòng … **`/api/auth/*` chuyển Node**.

Tức lượt đo 15/12 **không** dùng `/api/auth/login` của Rust — nó đẩy sang Node, nên nhận đúng `{user}`.
Lượt đo 28/12 của `gate-mod.ps1` thì không đẩy, nên lệch mới lộ. Bài học: **"đạt qua cổng Rust" chỉ có
nghĩa khi nói rõ tuyến nào thật sự do Rust phục vụ** — đúng điều bản đồ cổng đang làm.

Ghi chú: `tests/contract/lib/env.cjs:81` đã **bù** lệch này từ trước
(`(last.data.user || last.data).must_change_password`, kèm chú thích "Node: {user}, Rust: phẳng").
Nên 17 bộ "đã sạch" ở mục A của `BAN-DO-CONG.md` đi qua được là nhờ lớp bù đó, **không phải** vì cổng
Rust trả đúng hình dạng. Lệch gốc vẫn còn nguyên.

### Bản vá: mượn của lane 1, KHÔNG đẩy trên nhánh này

`auth.rs` là **file lõi dùng chung và là việc của lane 1** (`gate/hrm-ipm`). Lane 4 (`gate/attendance`)
đã gặp đúng lệch này và cũng mượn-rồi-hoàn-nguyên. Lane 5 làm giống hệt:

- Vá để đo: trong `login` và `me`, **giữ nguyên các trường phẳng** (giao diện Vue
  `web/src/stores/auth.js:94` đọc phẳng, đổi sang `{user}` là gãy màn đăng nhập), và **thêm** khoá
  `user` lồng vào trỏ tới cùng bộ trường — khách kiểu Node đọc `r.data.user`, Vue đọc phẳng, không ai gãy.
- Đo xong **hoàn nguyên**: `git checkout -- crates/platform-web/src/auth.rs`.
- 👉 **Nhánh `gate/citizen-payroll` KHÔNG chứa bản vá `auth.rs`.** Con số 206/0 và 150/0 ở mục 1 là số
  đo thật, nhưng chỉ ra lại được khi nhánh của lane 1 đã hợp nhất.

## 3. Ca lệch thật — và đã làm gì với nó

Sau khi đăng nhập trả đúng hình dạng, **toàn bộ 356 ca của hai bộ chỉ còn đúng MỘT ca lệch**:

| Bộ | Ca | Node | Rust (trước vá) | Xử lý |
|---|---|---|---|---|
| `citizen` | `Thiếu header chống CSRF bị chặn` (`api-test.mjs:433`) | **403** | **200 — cho qua** | **ĐÃ VÁ** |

Chi tiết ở mục 4 — đây đồng thời là chỗ **Rust lỏng hơn Node**, nên nó nằm ở mục nổi bật.

**Không có ca nào cố ý để lệch.** Không sửa một dòng nào trong `payroll.rs` / `payroll/` — phân hệ
Lương khớp Node từng ca ngay khi đăng nhập trả đúng hình dạng, nó không nợ gì bản port.

## 4. ⚠ CHỖ RUST LỎNG HƠN NODE

### 4.1. `POST /api/public/citizen/lookup` không kiểm CSRF — ĐÃ VÁ

**Tuyến:** `POST /api/public/citizen/lookup` (tra cứu tình trạng đơn thư).
**Vai trò:** **không cần đăng nhập** — đây là tuyến công khai duy nhất của phân hệ.

Node đặt `csrfGuard` ở **lớp chung** (`server/core/auth.js:217`): mọi yêu cầu ngoài
`GET/HEAD/OPTIONS` — kể cả tuyến công khai — phải mang `X-Requested-With: qtdh`, thiếu thì **403**.
Bản Rust kiểm CSRF **theo từng handler** (`guard_csrf`), và handler `lookup` trong
`citizen/public.rs` là handler ghi/POST **duy nhất của phân hệ bị bỏ sót**. Hệ quả trước khi vá:

- Một trang web bất kỳ có thể khiến trình duyệt người dùng POST sang tuyến này (Node chặn, Rust không).
- Yêu cầu không có header vẫn **ăn mất lượt** của bộ đếm giới hạn tần suất, vì nó chạy trước khi bị chặn.

Mức độ lộ dữ liệu của chính tuyến này vẫn hẹp (chỉ trả trạng thái + mốc ngày, và cần đúng mã tra cứu
10 ký tự), nhưng **đó là một lớp bảo vệ Node có mà Rust không có** — đúng loại lệch mà bản giao việc
nói là lỗ hổng, không phải "lệch nhỏ".

**Đã vá** trong `crates/platform-web/src/citizen/public.rs` (file của lane này): gọi `guard_csrf`
**trước** bộ đếm tần suất, để yêu cầu bị chặn không ăn mất lượt — khớp đúng thứ tự của Node.

Đã soát lại **toàn bộ** handler ghi của hai phân hệ sau khi vá: mọi handler `POST/PUT/DELETE` của
`citizen/` (schedules, receptions, petitions, deliveries, files, templates, workflow) và của
`payroll/` (r_main, r_extra, reauth) đều có `guard_csrf`/`write_guard`. Không còn chỗ nào thiếu.

### 4.2. Tuyến Rust CÓ mà Node KHÔNG CÓ — bề mặt mới trên dữ liệu lương, bộ kiểm không phủ

| Tuyến | Node |
|---|---|
| `GET /api/payroll/slips/{pid}/pdf` | **không có** |
| `GET/POST/PUT /api/payroll/reauth` | **không có** |

Không phải lệch của một tuyến Node sẵn có, mà là **chức năng mới** bản Rust thêm vào. Không phải lỗ
hổng: `slip_pdf` đi qua đúng hai lớp như xem phiếu trên màn hình (`my_slip_row` — chỉ phiếu của chính
mình, chỉ kỳ đã gửi) và còn **chặt hơn** vì có `reauth::require`. Nhưng **không ca kiểm nào phủ
chúng**, vì bộ kiểm hợp đồng chỉ đo những gì Node có. **Để nguyên, không đụng** — ghi lại để HCTH biết
có một đường sinh tệp PDF chứa số tiền lương mà lưới an toàn hợp đồng chưa canh.

### 4.3. Tuyến `citizen` vẫn RƠI XUỐNG NODE qua proxy (chưa thật sự port)

`citizen.rs` ở gốc 0 dòng là đúng — toàn bộ nằm trong `citizen/`. Nhưng **không phải tuyến nào trong
đó cũng do Rust phục vụ**. Đọc `citizen/mod.rs:1263` (`let px = rest::proxy_any`), các tuyến sau vẫn
proxy nguyên vẹn sang Node:

| Tuyến | Ai phục vụ |
|---|---|
| `GET /api/citizen/receptions/export` | Node |
| `GET /api/citizen/petitions/export` | Node |
| `GET /api/citizen/reports/export` | Node |
| `PUT /api/citizen/config` | Node |
| `DELETE /api/citizen/files/{fid}` | Node |
| `POST /api/citizen/petitions/{id}/workflow` | Rust kiểm quyền rồi mới proxy sang Node |

Các ca kiểm của những tuyến này **đạt vì Node đang trả lời**, không phải vì Rust làm đúng. Đây không
phải lỗ hổng (quyền do Node kiểm, đúng y bản gốc), nhưng là điều lane Nền phải biết **trước khi bật
`citizen` trong `PORTED_MODULES` thật**: bật xong vẫn còn phụ thuộc Node ở sáu đường trên, trong đó
hai đường xuất sổ chứa đầy đủ thông tin công dân.

Đã kiểm `proxy.rs`: proxy **xoá mọi header `x-gateway-*` do client gửi** rồi tự khẳng định danh tính,
và Node **không đọc** `x-gateway-*` ở đâu cả (grep toàn `server/` ra 0 kết quả) — nên Node tự xác thực
lại bằng cookie phiên. Không có đường tiêm danh tính qua proxy.

### 4.4. Chỗ Rust CHẶT HƠN Node (ghi để đối chiếu, không phải lỗ hổng)

- `citizen_template` trong sổ thực thể per-object: Node khai
  `canManage(u) || ctx.rbac.can(u, PERM.manage) || canSeeAll(u) || canHandle(u)` — nhánh
  `ctx.rbac.can` **có tính** quyền `*` của quản trị. Bản Rust (`citizen/mod.rs:1196`) thiếu đúng nhánh
  đó. Không quan sát được trên các tuyến đã port, vì `core_files/rules.rs:220` đã thêm lại nhánh
  `u.can("citizen.manage")` cho đường mở tệp. **Để nguyên, không đụng** — sửa sẽ là nới quyền cho
  admin, mà lệnh thường trực nói admin KHÔNG vượt quyền thực thể đã đăng ký.
- `payroll`: `my_income`, `slip_pdf`, `slip_mine` đòi `reauth::require` (xác nhận lại mật khẩu) mà Node
  không đòi.
- `mask_person` (`citizen/mod.rs:444`) **luôn** gỡ `name_norm`/`id_norm` khỏi phản hồi, bất kể quyền
  người xem — Node dựa vào việc câu SELECT không chọn hai cột đó.

### 4.5. Đã soát mà KHÔNG thấy lệch

Soát từng hàm, Rust khớp Node 1:1 — ghi lại để lần sau không phải soát lại:

- Hàm quyền gốc hai bên **trùng từng dòng**: `citizen` (`service.js:34-57` ↔ `citizen/mod.rs:213-273`)
  gồm `has/canSeeAll/canReceive/canHandle/canManage/canSecret/canReport/canEditSchedule/permsOf` và
  per-object `canViewPetition/canWorkPetition/canDecidePetition/canEditPetition/canViewReception/
  identityVisible/cccdVisible`; `payroll` (`service.js:44-49` ↔ `payroll/svc.rs:73-87`) gồm
  `has/canManage/canApprove/canViewAll/canRead`, và `manageOnly`/`readOnly` ↔ `need_manage`/`need_read`
  khớp đúng danh sách quyền.
- Cả hai bên `has()` đều là **thành viên tập quyền trực tiếp**, quyền `*` KHÔNG được tính. Bộ kiểm
  xác nhận bằng ca thật: quản trị nhận **403** ở xem lượt tiếp, xem đơn, vào sổ, và danh sách đơn trả
  `total = 0`.
- `canViewFile` của Node (xem được bản ghi **VÀ** được xem danh tính) **có** ở bản Rust, tại
  `core_files/rules.rs:254-256` — chú thích TODO trong `citizen/mod.rs:1199` nói "chưa có" là **đã cũ**,
  không đúng thực tế. (Quan trọng, vì `gate-mod.ps1` bật `PORTED_CORE=…,files,…` nên `/api/files/*`
  do Rust phục vụ. Nếu luật này thiếu thì bản quét đơn tố cáo sẽ mở được bởi người bị che danh tính.)
- Dữ liệu công dân **không** vào tìm kiếm toàn cục ở cả hai bên (`server/modules/citizen/index.js:14`
  khai rõ; `core_search.rs` không có `citizen`/`ct_petitions`/`ct_receptions`). Bước quét rò rỉ cuối
  `api-test.mjs` (chạy nhờ `DB_PATH`) cũng đạt: không có thông tin công dân lọt vào nhật ký, thông báo,
  công việc.
- Giới hạn tần suất tra cứu công khai: Rust có đủ (`public.rs:164-174`), và `peer_ip` +
  `into_make_service_with_connect_info` chống giả mạo `X-Forwarded-For` đúng như `req.ip` của Node.
- `mask_id` hai bên ra cùng kết quả (che hết, giữ 4 ký tự cuối).

## 5. Đã sửa gì

Chỉ **một file**, nằm trong phạm vi của lane:

```
platform-rust/crates/platform-web/src/citizen/public.rs   +7 dòng
```

**Không sửa** `payroll.rs`, `payroll/`, `citizen/mod.rs`, và **không sửa** `main.rs`, `rbac.rs`,
`scope.rs`. Bản vá `auth.rs` đã hoàn nguyên (mục 2). **Không thêm tên phân hệ nào vào
`PORTED_MODULES`.** **Không sửa một dòng nào trong bộ kiểm.**

## 6. Bẫy môi trường

Worktree mới **không có `node_modules`** (nằm trong `.gitignore`), nên `gate-mod.ps1` treo ở bước
"Node san sang": `server/index.js` chết ngay với `Cannot find module 'express'` còn `Wait-Up` cứ thử
lại cho hết `-BootTimeoutSec` (150 giây) rồi mới chịu in nhật ký. Chạy `npm ci` trong worktree trước.
(Lane 4 ghi cùng bẫy — nó tốn của mỗi lane khoảng 5 phút.)

Thêm một bẫy của lane này: gọi `.\build.ps1` **qua `powershell -Command`** bị chặn vì chính sách thực
thi (`PSSecurityException: UnauthorizedAccess`), mà `$LASTEXITCODE` lại rỗng nên nhìn như build xong.
Gọi thẳng trong phiên PowerShell thì chạy.

## 7. Trạng thái cổng

- `.\build.ps1 build -p platform-web -j 2` — xanh.
- `.\build.ps1 test -j 2` — xanh: 26 đạt / 0 lỗi, rồi 417 đạt / 0 lỗi / 1 bỏ qua.
- Nhánh `gate/citizen-payroll` đã đẩy.

## 8. Việc để lại cho người khác

1. **Lane 1 / lane Nền:** hợp nhất bản vá hình dạng phản hồi `/api/auth/login` + `/api/auth/me`. Trước
   khi có nó, hai bộ này chạy trên `main` vẫn chết đúng như `BAN-DO-CONG.md` ghi. Sau khi có, hai bộ
   **không cần ai làm gì thêm** — chạy lại để xác nhận là đủ.
2. **Lane Nền:** cân nhắc chuyển kiểm CSRF của bản Rust từ "mỗi handler tự gọi" sang **một lớp chung**
   như Node. Lane này chỉ vá được handler bị sót trong phạm vi của mình; kiểu kiểm theo từng handler
   thì chỉ cần quên một chỗ là thủng, và `citizen/public.rs` là bằng chứng đã thủng một lần.
3. **HCTH quyết:** có bật `citizen`, `payroll` trong `PORTED_MODULES` thật hay không — lane này không
   bật. Nếu bật, đọc mục 4.3 trước: sáu tuyến `citizen` vẫn rơi xuống Node, trong đó hai tuyến xuất sổ
   mang đầy đủ thông tin công dân.
4. **HCTH quyết:** `GET /api/payroll/slips/{pid}/pdf` và `/api/payroll/reauth` là chức năng bản Rust
   thêm, Node không có, và lưới an toàn hợp đồng chưa canh (mục 4.2).
