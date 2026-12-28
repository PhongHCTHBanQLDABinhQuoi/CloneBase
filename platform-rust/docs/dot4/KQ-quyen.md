# Đợt 4 — Lane 1 (`hrm`, `ipm-gpmb`): kết quả đo và những gì đã vá

> Đo ngày 28/12/2026 trong worktree `CloneBase-g1`, nhánh `gate/hrm-ipm`, cặp cổng riêng **8411/8412**,
> mỗi lượt một CSDL tạm mới trong `%TEMP%`. **Không lượt nào chạm cổng 8080/8081 hay `data/app.db` thật.**
> Lệnh: `platform-rust\scripts\gate-mod.ps1 -Suites <bộ> -NodePort 8411 -RustPort 8412 -Repo "D:\code banqlda\CloneBase-g1"`,
> chạy **mỗi lần một bộ**, thêm `-NodeControl` cho bản đối chiếu.

## 1. Số thật — cả hai bộ, cả hai chiều, trước và sau khi vá

| Bộ | Node (đối chiếu) | Rust **trước** khi vá | Rust **sau** khi vá | Rust **đo lại** sau bản vá `UPLOAD_DIR` của lane 6 |
|---|---|---|---|---|
| `hrm` | **275 đạt / 0 lỗi** (5,4 s) | **1 đạt / 2 lỗi** | **275 đạt / 0 lỗi** (20,2 s) | **275 đạt / 0 lỗi** (27,3 s) |
| `ipm-gpmb` | **228 đạt / 0 lỗi** (4,4 s) | **2 đạt / 2 lỗi** | **228 đạt / 0 lỗi** (17,1 s) | **228 đạt / 0 lỗi** (28,4 s) |

**Cả hai bộ đã đạt mục tiêu: khớp Node từng ca qua cổng Rust.**

### Đã đo lại sau bản vá `UPLOAD_DIR` (`gate-mod.ps1`, commit `37e76c0` của lane 6)

Lane 6 phát hiện `gate-mod.ps1` không đặt `UPLOAD_DIR` cho tiến trình Rust, nên Rust ghi tệp tải lên vào
`platform-rust/../data/uploads` (thư mục `data/` của chính worktree) trong khi Node đọc theo `DATA_DIR=$tmp`.
Ba cột đầu của bảng trên đo bằng script **chưa vá**. Đã `git pull --rebase` lấy bản vá và **đo lại cả hai bộ**:
con số **không đổi** — cột cuối. Nghĩa là lỗi đó **không ăn vào `hrm` và `ipm-gpmb`**; kết luận ở §2 giữ nguyên.

Xác nhận độc lập rằng bản vá có tác dụng: sau hai lượt đo lại, `data/uploads` trong worktree **vẫn đúng 30 tệp**
(không ghi thêm gì), còn 17 tệp tải lên của lượt `hrm` mới nằm trong `%TEMP%\qtdh-gate-f99faf6e\uploads`.

30 tệp kia là rác của các lượt đo **trước** bản vá, nằm ở `CloneBase-g1\data\uploads` — thư mục đã bị
`.gitignore` bỏ qua nên **không có gì lọt vào repo**, và **không phải** `data/` của hệ thật
(`D:\code banqlda\CloneBase\data`). Lane 1 để nguyên, không tự xoá.

Kiểm thêm để chắc bản vá (chạm file lõi) không phá chỗ khác:

| | Kết quả |
|---|---|
| `build.ps1 build -p platform-web -j 2` | xanh (lần đầy đủ 20 m 54 s; sau khi vá, dựng lại 42,5 s) |
| `build.ps1 test -j 2` | xanh — 26 + 417 đạt, **0 lỗi**, 1 bỏ qua |
| bộ `core` qua cổng Rust (nhóm lõi, trước đợt này là 404/0) | **404 đạt / 0 lỗi** — không đổi |

Cổng kiểm tuyến (`node platform-rust/scripts/kiem-tuyen-gateway.mjs <phân hệ>`), **sạch cả ba**:

| Phân hệ | Node | Rust xử lý | nuốt nhầm | 405 | xuống Node | Mã thoát |
|---|---|---|---|---|---|---|
| `hrm` | 83 tuyến | 75 | 0 | 0 | 8 | 0 |
| `ipm` | 63 tuyến | 63 | 0 | 0 | 0 | 0 |
| `gpmb` | 22 tuyến | 22 | 0 | 0 | 0 | 0 |

Tức **cả hai điều kiện của cổng hợp nhất lane Module đều đạt** cho `hrm`, `ipm`, `gpmb`
(`tests/contract/<module>` 100% qua cổng + `kiem-tuyen-gateway.mjs` sạch). Việc thêm tên vào
`PORTED_MODULES` vẫn **để HCTH quyết**, đúng yêu cầu của đợt 4 — lane 1 không tự bật.

Ghi chú về cách đếm: cả hai chiều đều bỏ `hrm/inproc.mjs` (“chỉ chạy khi runner tự khởi động máy chủ”),
nên 275 là con số **so sánh được** giữa hai bên, không phải toàn bộ bộ `hrm`.

## 2. Nguyên nhân thật — KHÔNG phải lệch phân quyền

`BAN-DO-CONG.md` §B xếp `hrm` và `ipm-gpmb` vào nhóm “lệch phân quyền”. **Chẩn đoán đó sai.**
Cả hai hỏng vì **một lệch duy nhất ở hình dạng phản hồi đăng nhập**, nằm ở tầng xác thực dùng chung.

- Node (`server/core/routes.js:94`): `POST /api/auth/login` trả `{ user: publicUser(user), nav }` — **có bọc `user`**.
- Rust (`crates/platform-web/src/auth.rs`): trả **phẳng** `{id, username, full_name, title, is_admin, perms, must_change_password}`,
  **không có khoá `user`**. `GET /api/auth/me` lệch y hệt (Node `{user, nav}`, Rust phẳng + `nav`).

Chuỗi hỏng: bộ kiểm đọc `r.data.user.must_change_password` → `undefined` → **bỏ qua bước đổi mật khẩu** →
tài khoản vẫn `must_change_password = 1` (cả Node lẫn Rust đều đặt 1 khi tạo người dùng:
`server/modules/admin/index.js:170`, `admin.rs:787`) → cổng chung `gate_decision` (`auth.rs`) chặn
**403 `MUST_CHANGE_PASSWORD`** ở **mọi** tuyến `/api/*` ngoài `/api/auth/*`.

### Bằng chứng đo được (đọc CSDL tạm của chính lượt chạy hỏng, không chép giá trị dữ liệu)

Lượt `hrm` qua Rust, bảng `security_log` có **đúng một** dòng:

| user_id | method | path | status |
|---|---|---|---|
| 8 | GET | `/api/hrm/people` | 403 |

Cùng CSDL đó: người dùng `8` mang vai trò `hr` + `staff`; vai trò `hr` **đã** được cấp đủ
`hrm.manage` và `hrm.view_all` (2/2 bản ghi `role_permissions`); và người dùng `8` vẫn còn
`must_change_password = 1` — cùng với **20** tài khoản khác trong CSDL.
Dòng 403 đó do `auth_middleware` ghi (cổng chung), **không phải** do mã của `hrm`:
`/api/hrm/people` trong bản Rust **không hề có cổng quyền nào** — nó lọc theo phạm vi, không trả 403.

Lượt `ipm-gpmb` qua Rust, `security_log`:

| user_id | vai trò | path | status |
|---|---|---|---|
| 26 | `staff` | `/api/ipm/meta` | 403 |
| 26 | `staff` | `/api/ipm/projects` | 403 |
| 22 | `staff`,`ipm_manager` | `/api/ipm/meta` | 403 |
| 23 | `staff`,`ipm_finance` | `/api/ipm/meta` | 403 |

Vai trò `ipm_manager` có `ipm.manage`,`ipm.view`; `ipm_finance` có `ipm.finance`,`ipm.view`,`gpmb.finance`,`gpmb.view` —
quyền cấp **đúng**. Cả 22 và 23 đều còn `must_change_password = 1`.

**Lưu ý quan trọng:** 2 ca “đạt” của `ipm-gpmb` trước khi vá là **đạt nhầm**. Bộ kiểm mong
`nv` (nhân viên thường) bị 403 ở `/api/ipm/meta` và `/api/ipm/projects`; nó đúng là 403, nhưng vì cổng
đổi mật khẩu chứ không vì thiếu quyền. Tức con số “2 đạt” cũ không nói lên điều gì về phân quyền.

### Lệch này đã bị biết từ trước và được giấu trong bộ kiểm

Các bộ **đã sạch** đều có sẵn mẹo vá tạm `(r.data.user || r.data)` ngay trong lib của chúng, kèm chú thích
“Node: `{user}`, Rust: phẳng”: `tests/contract/lib/env.cjs:81`, `core/api-test.mjs:31`,
`docs-esign/lib.mjs:55`, `requests/*:40`. Nghĩa là **lệch hợp đồng này đã được nhìn thấy và che đi ở phía
bộ kiểm thay vì sửa ở bản port**. Vì vậy nó không bao giờ lộ ra ở các báo cáo đợt trước.

## 3. Danh sách ca lệch và xử lý từng ca

| Bộ | Ca | Biểu hiện | Xử lý |
|---|---|---|---|
| `hrm` | `A1 HR xem danh sách` | 403 (vai trò `hr`, Node cho qua) | **ĐÃ VÁ** — bọc khoá `user` ở phản hồi đăng nhập |
| `hrm` | `A2 danh sách không có trường nhạy cảm` | `r.data.every is not a function` (`test-api.mjs:114`) — thân phản hồi là object lỗi 403, không phải mảng | **ĐÃ VÁ** — cùng một nguyên nhân với A1, hết theo |
| `ipm-gpmb` | `quyền QLCTXD: manage, values, không finance` | `mq.perms` là `undefined` vì `/api/ipm/meta` trả 403 | **ĐÃ VÁ** — cùng nguyên nhân |
| `ipm-gpmb` | Kịch bản dừng tại `test-api.mjs:88` | `Cannot read properties of undefined (reading 'finance')` — `mk2.perms` `undefined`, cùng lý do | **ĐÃ VÁ** — cùng nguyên nhân |

**Không ca nào cố ý để lệch.** Sau khi vá, hai bộ khớp Node từng ca (275/0 và 228/0).

Không nới một quyền nào. Bản vá **không chạm** `rbac.rs`, `scope.rs`, `hrm*`, `ipm*`, `gpmb*`, không chạm
`PORTED_MODULES`, và không sửa bộ kiểm.

## 4. ⚠ Chiều ngược lại: Rust có chỗ nào LỎNG HƠN Node không?

Bộ kiểm chỉ bắt được chiều **Rust chặt hơn** (nó kiểm ca hợp lệ). Chiều **lỏng hơn** là lỗ hổng, phải tự đi
tìm. Đã đọc và đối chiếu từng hàm quyết quyền, từng tuyến và từng luật per-object của ba phân hệ với bản Node.

### 4.1 Kết luận: KHÔNG tìm thấy chỗ nào Rust lỏng hơn Node ở `hrm`, `ipm`, `gpmb`

Đối chiếu đã làm:

| Tầng | Đối chiếu | Kết quả |
|---|---|---|
| Hàm quyền `hrm` | `can_manage`/`can_view_all`/`has_sensitive`/`can_view_profile`/`can_view_sensitive`/`scope_dept_ids` ↔ `server/modules/hrm/service.js:114-123` | **khớp 1:1** |
| Hàm quyền `gpmb` | `can_view`/`manage_any`/`in_scope`/`can_edit`/`can_pii`/`can_money`/`can_pay`/`report_money`/`can_settings` ↔ `server/modules/gpmb/service.js:36-89` | **khớp 1:1** |
| Tuyến `hrm` | 90 handler, từng cái so với `server/modules/hrm/routes.js` + `h3`/`h4`/`tpl` | khớp; các handler không có cổng (`people_list`, `reports`, `export`, `settings_get`) đúng y Node — chúng lọc theo phạm vi (`people_where`, `report_scope`) chứ không chặn |
| Tuyến `ipm` | `projects`/`finance`/`procure`/`reports`/`catalogs`/`overview` so với 4 tệp `routes-*.js` | khớp; `finance.rs` chặn `fin(&u)` ở **cả 9** handler, đúng như `fin(req)` của Node |
| Tuyến `gpmb` | 22 handler so với `server/modules/gpmb/routes.js` | **khớp 1:1**, cùng cổng và cùng lời |
| Per-object (tệp, bình luận) | `hrm_contract`,`hrm_profile`,`hrm_document`,`hrm_decision`,`hrm_template`,`hrm_change_request`,`ipm_project`,`ipm_legal`,`ipm_contract`,`ipm_package`,`gpmb_case` — `can_view`/`can_comment`/`can_attach` + `delete_rule` trong `core_files/rules.rs` ↔ `entities.register(...)`/`canDeleteFile` | **khớp 1:1** |

### 4.2 Những chỗ Rust CHẶT HƠN Node (đúng lệnh thường trực số 2, giữ nguyên)

- `ipm`: Node `canManage = rbac.can(u, 'ipm.manage')` ⇒ tài khoản quản trị mang `*` **vượt** được; bản Rust
  `can_manage = has(u, PERM_MANAGE)` ⇒ **không vượt**. Tương tự `canProcure`/`canSettings`. Chính chú thích
  trong `server/modules/ipm/service.js:30` thừa nhận bản Rust là mốc chuẩn. Bộ kiểm cũng đòi
  `admin ... perms.values === false`.
- `rbac.rs`: vai trò thừa hưởng qua **nhóm người dùng** bị bỏ nếu nhóm chưa tới ngày hoạt động hoặc đã hết hạn;
  Node không xét. Vai trò `admin` và quyền `*` **không bao giờ** thừa hưởng qua nhóm.
- `policy.rs`: có `security.password_max_age_days` (bắt đổi mật khẩu định kỳ). **Node không có khái niệm này**
  (`grep password_max_age_days server/` trống) — chặt thêm, không phải lỗ hổng.

### 4.3 Tuyến chỉ có ở bản Rust, KHÔNG có mốc Node để đối chiếu

Những tuyến sau không tồn tại trong `server/` (đã `grep` toàn bộ), nên không thể nói “khớp hay lệch” —
ghi lại để HCTH biết là chúng **chưa từng được bản Node kiểm chứng**:

`/api/hrm/decision-approval`, `/api/hrm/approvals`, `/api/hrm/decisions/{id}/submit|approve|reject|send`,
`/api/hrm/contracts/{id}/send`, `/api/hrm/employee-code/next`, `/api/hrm/violation-rules`,
`/api/hrm/people/{uid}/violations`, `/api/hrm/people/{uid}/email-change`, `/api/hrm/handover/{uid}`.

Quyền của chúng đã kiểm: `need_manage` / `need_sensitive` / `need_self_or_hr`, riêng `handover` đòi
`admin.handover.manage` và cấm tự bàn giao cho chính mình. Hai handler `approve`/`reject` trong
`hrm/extra.rs` kiểm quyền theo **người duyệt được chỉ định** chứ không theo `need_manage` — đúng ý nghiệp vụ,
nhưng **không có bản Node để đối chiếu**.

## 5. Việc đã sửa ở file lõi dùng chung — 6 lane đọc kỹ chỗ này

Đã sửa **một** file lõi: `platform-rust/crates/platform-web/src/auth.rs`, **đúng một chỗ** —
hàm `login()` — không đổi logic quyền: bọc thêm khoá `user` (lồng) cạnh các trường phẳng đang có,
qua hàm phụ `with_user_key(flat: Value) -> Value`. **Giữ nguyên toàn bộ trường phẳng** vì giao diện Vue
của bản Rust đọc phẳng (`web/src/stores/auth.js` đặt `user.value = me`, và bản đã dựng sẵn trong
`web/dist` cũng vậy) — phản hồi mới là **tập cha** của Node, không phá giao diện.
Không đụng `main.rs`, `rbac.rs`, `scope.rs` hay phần đăng ký thực thể.

### `/api/auth/me` do lane 3 vá — lane 1 đã RÚT phần chồng lấn

Bản đầu của lane 1 vá **cả** `login` lẫn `me`. Sau đó lane 3 (`gate/training`, commit `d7965dd`) báo là họ
cũng đã vá `me` theo đúng cách tập cha, và bản của họ **phong phú hơn**: thêm 4 trường `publicUser` mà
`platform_core::User` đã sẵn có (`department_id`, `is_manager`, `managedDeptIds`, `directReportIds`).
Hai nhánh cùng sửa một khối mã thì gộp chắc chắn xung đột, nên **lane 1 đã rút hẳn thay đổi ở `me`**,
trả khối đó về nguyên bản, giữ lại duy nhất phần `login` mà lane 3 không đụng.

Kết quả: diff của `gate/hrm-ipm` so với `main` ở `auth.rs` còn **đúng một hunk** (quanh dòng 406, hàm
`login`), còn `gate/training` **đúng một hunk** ở `me` (quanh dòng 543). **Hai nhánh không chồng lấn**,
gộp theo thứ tự nào cũng sạch.

Đã **thử gộp khan** để xác nhận, không tạo commit nào:
`git merge-tree --write-tree HEAD origin/gate/training` → **mã thoát 0, không một xung đột nào**.
Đọc `auth.rs` trong cây kết quả: có **đủ cả hai** bản vá — `login` gọi `with_user_key` (dòng 409) và `me`
của lane 3 với `managedDeptIds` cùng `body.insert("user", ...)` (dòng 581, 591).

Đã đo lại toàn bộ sau khi rút, vì đây là file lõi: xem cột cuối §1 và bảng dưới.

| | Kết quả sau khi rút thay đổi ở `me` |
|---|---|
| `hrm` qua cổng Rust | **275 đạt / 0 lỗi** (32,3 s) |
| `ipm-gpmb` qua cổng Rust | **228 đạt / 0 lỗi** (24,5 s) |
| `core` qua cổng Rust (hồi quy — bộ này có đọc `/api/auth/me`) | **404 đạt / 0 lỗi** (42,2 s) |
| `build.ps1 build -p platform-web -j 2` | xanh (56,9 s) |
| `build.ps1 test -j 2` | xanh — 26 + 417 đạt, 0 lỗi |

Hai bộ của lane 1 **không gọi `/api/auth/me`**, và `core` vốn đã 404/0 từ trước mọi thay đổi ở `me`, nên
việc rút không làm xấu con số nào. Nếu nhánh của lane 3 vì lý do gì đó không gộp, `/api/auth/me` chỉ quay
về đúng trạng thái mà 17 bộ sạch đã được đo — không có hồi quy.

**Việc dọn sau khi gộp (không gấp):** `login` dùng `with_user_key`, còn `me` của lane 3 nội tuyến cùng một
phép bọc. Gộp xong nên cho `me` dùng lại hàm đó cho khỏi hai lối làm một việc.

### Bản vá này nhiều khả năng gỡ luôn cho các lane khác

Đọc mã bộ kiểm, **bốn bộ lệch nữa** hỏng vì đúng nguyên nhân này (chưa tự đo lại, chỉ đọc mã):

| Bộ | Chỗ hỏng | Khớp với triệu chứng ở `BAN-DO-CONG.md` |
|---|---|---|
| `citizen` | `citizen/api-test.mjs:35,40` — `c.user = r.data.user` ⇒ `undefined` | “chết (mã 1)” |
| `training` | `training/api-test.mjs:31,48` — `.data.user.id` | “`reading 'id'` của `undefined` tại `api-test.mjs:48`” |
| `recruit-training` | `recruit-training/api-test.mjs:33,50` | “`reading 'id'` của `undefined` tại `api-test.mjs:50`” |
| `timeoff-attendance` | `timeoff-attendance/tlib.mjs:38,42` — `r.data.user.must_change_password` | “chết (0xC0000409)” |

Lane phụ trách các bộ đó: **rebase lấy commit này trước, chạy lại rồi hãy đi tìm nguyên nhân khác.**

## 6. Việc để HCTH quyết / ghi nhận, không tự làm

1. **`HRM-H3.md:34` đã lỗi thời, nên gỡ.** Dòng đó cảnh báo “đăng nhập qua cổng bỏ qua xác thực 2 lớp:
   `auth.rs::login` không kiểm `users.totp_secret`”. Đọc lại mã: WAVE 8.7 **đã vá** — `auth.rs` kiểm
   `users.totp_secret`, ghi `login_challenges` (hạn 5 phút) và trả `{twofa_required, challenge}`, bước 2
   `/api/auth/login/2fa` rơi xuống Node. Lane 1 **không sửa** dòng tài liệu đó vì nằm ngoài phạm vi;
   đề nghị HCTH cho gỡ.
2. **`BAN-DO-CONG.md` §B nên sửa chẩn đoán** của `hrm` và `ipm-gpmb`: không phải “lệch phân quyền”.
   Lane 1 không tự sửa tệp của phiên điều phối.
3. **Lệch phụ chưa vá, chưa chạm bộ kiểm nào:** `login()` trả `must_change_password` chỉ theo cột CSDL,
   trong khi cổng chung `gate_decision` còn tính thêm `policy::expired` (hết hạn mật khẩu định kỳ). Người
   dùng quá hạn theo chính sách sẽ bị 403 nhưng phản hồi đăng nhập vẫn báo `must_change_password: false`.
   Hiện vô hại vì `security.password_max_age_days` mặc định 0 (tắt) và Node không có tính năng này. Nếu
   HCTH định bật, phải vá chỗ này trước.
4. **Chưa bật `PORTED_MODULES` thật.** Đúng yêu cầu: không thêm tên phân hệ nào vào `.env` hay `main.rs`.
   Bật thật trên hệ là quyết định của HCTH.
5. **`node_modules` trong worktree:** worktree `CloneBase-g1` không có `node_modules` (bị `.gitignore`), nên
   Node của bộ kiểm chết ngay với `Cannot find module 'express'`. Đã tạo **junction** từ
   `CloneBase-g1\node_modules` sang `CloneBase\node_modules` để chạy đo. Không ghi gì vào repo. Lane nào
   gặp cùng lỗi thì làm y vậy. **Nên thêm bước này vào `gate-mod.ps1`** để khỏi mất thời gian mò.

## 7. Lỗi hạ tầng gặp khi đo (không phải của bản port)

- `prep-personas.mjs` chết một lần với `Assertion failed: !(handle->flags & UV_HANDLE_CLOSING), file src\win\async.c, line 94` —
  đúng họ lỗi libuv trên Windows mà `BAN-DO-CONG.md` §C đã ghi. Chạy lại là qua.
- Khi một lượt chết giữa chừng, **Node của lượt đó còn sống và giữ cổng**; lượt sau thấy “Node san sang” của
  tiến trình cũ, rồi hỏng với `Khong dang nhap duoc admin` (mật khẩu ngẫu nhiên của lượt cũ). Phải tắt tiến
  trình cũ **theo PID giữ cổng**, không tắt theo tên (nhiều worktree cùng chạy `node server\index.js`).
  **Nên cho `gate-mod.ps1` dọn cổng trước khi khởi động.**

## 8. Hiệu năng ghi nhận thêm

| Bộ | Node | Rust (bản gỡ lỗi, phần chưa port đi vòng qua proxy) |
|---|---|---|
| `hrm` | 5,4 s | 20,2 s |
| `ipm-gpmb` | 4,4 s | 17,1 s |

Cùng hướng với §E của `BAN-DO-CONG.md`. Chưa kết luận được: đây là `target/debug`.
