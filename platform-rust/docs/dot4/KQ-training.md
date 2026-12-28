# Đợt 4 — Lane 3: `recruit-training` + `training`

Nhánh `gate/training`, worktree `D:\code banqlda\CloneBase-g3`, cổng riêng **8415 / 8416**.
Không lần chạy nào chạm cổng 8080/8081 hay `data/app.db` thật.

## 1. Số thật, cả hai lần chạy

Đo bằng `platform-rust/scripts/gate-mod.ps1`, mỗi lần gọi một CSDL tạm mới, hai chiều
(một lượt qua cổng Rust bật cả 29 phân hệ + 6 nhóm lõi, một lượt `-NodeControl` thẳng vào Node).

| Bộ | Node (đối chiếu) | Rust (qua cổng) | Trước khi vá (bản đồ 28/12) |
|---|---|---|---|
| `recruit-training` | **249 đạt / 0 lỗi** (5,3 s) | **249 đạt / 0 lỗi** (24,4 s) | chết, mã thoát 2 |
| `training` | **102 đạt / 0 lỗi** (2,8 s) | **102 đạt / 0 lỗi** (11,5 s) | chết, mã thoát 2 |

Bộ `core` chạy lại để kiểm tra việc sửa file lõi không phá gì: **404 đạt / 0 lỗi** qua cổng Rust —
đúng bằng con số trong `BAN-DO-CONG.md`.

Cả ba con số phía Rust ở trên là của **lượt đo lại bằng `gate-mod.ps1` đã vá `UPLOAD_DIR`**
(commit `37e76c0` của lane 6, đã rebase vào nhánh này trước khi đo lại). Lượt đo đầu của tôi chạy
bằng bộ gate cũ cũng ra đúng ba con số ấy, nhưng theo cảnh báo của lane 6 thì mọi số Rust đo bằng
bộ cũ đều không tin được, nên tôi bỏ chúng đi và chỉ ghi số của lượt sau. Ba bộ này không nhạy với
cái bẫy đó vì `POST /api/files` và `GET /api/files/{id}` đều nằm trong `PORTED_CORE=files`, tức
Rust vừa ghi vừa đọc trong cùng một thư mục của chính nó, không nhờ Node đọc hộ.

`build.ps1 build -p platform-web` xanh. `build.ps1 test -j 2` xanh: **26 + 417 đạt, 0 lỗi, 1 bỏ qua**.

`kiem-tuyen-gateway.mjs` sạch cho cả hai phân hệ, mã thoát 0:

```
## training: Node 53 tuyến | Rust xử lý 53 | nuốt nhầm 0 | 405 0 | xuống Node 0
## recruit:  Node 78 tuyến | Rust xử lý 78 | nuốt nhầm 0 | 405 0 | xuống Node 0
```

Tức **cả hai nửa của cổng hợp nhất cho lane này đã đạt**. Nhưng tôi **không tự gộp vào `main`** và
**không thêm tên vào `PORTED_MODULES`** — nhiệm vụ của lane nói rõ là để nhánh `gate/training` cho
phiên điều phối quyết, vì việc bật cờ phải đi cùng lane Nền.

### Lưu ý về cách gọi: `-Suites training` chạy HAI bộ

`tests/contract/run.mjs` chọn bộ theo `s.dir === w || s.modules.includes(w)`. Mà
`tests/contract/recruit-training/suite.json` khai `"modules": ["recruit", "training"]`, nên
`-Suites training` kéo theo **cả** `recruit-training`. Hệ quả cho con số ở trên:

- Số của `recruit-training` lấy từ lượt gọi `-Suites recruit-training` — **chạy một mình**, CSDL sạch.
- Số của `training` lấy từ lượt gọi `-Suites training` — `recruit-training` chạy trước nó trên
  **cùng một CSDL**. Tức `training` đạt 102/0 ngay cả khi có bộ chạy trước làm bẩn vai trò người
  thử; đây là điều kiện khó hơn chứ không dễ hơn. Không có cách gọi nào bắt `run.mjs` chạy riêng
  mỗi `training` mà không sửa bộ kiểm, nên tôi để nguyên và ghi lại ở đây.

## 2. Nguyên nhân gốc, nói bằng lời

Cả hai bộ chết cùng một chỗ và cùng một lý do: **`GET /api/auth/me` của cổng Rust trả phẳng, còn
Node trả lồng**.

Node (`server/core/routes.js:164`) trả `{ user: publicUser(req.user), nav: navFor(...) }` — thông tin
người dùng nằm trong trường `user`. Cổng Rust (`auth::me`) trả thẳng `{ id, username, perms, nav, … }`
ở cấp gốc, không có trường `user` nào cả. Chú thích trong mã Rust nói là "cùng tên trường với bản Node
nhưng đặt phẳng" — tức đây là lựa chọn cố ý từ trước, không phải sót.

Hai bộ kiểm đọc thẳng `(...).data.user.id` ở dòng chuẩn bị đầu kịch bản
(`recruit-training/api-test.mjs:50`, `training/api-test.mjs:48`) để lấy id của 9 người thử. Trên Rust
`data.user` là `undefined` ⇒ `Cannot read properties of undefined (reading 'id')` ⇒ kịch bản dừng
ngay, chưa chạy được ca nào. Đúng là "một chỗ hỏng, chết cả hai bộ" như dự đoán của phiên điều phối.

**Vì sao 17 bộ kia không chết:** chúng đều tự chịu cả hai hình dạng. `core/api-test.mjs:31` có một
dòng chuẩn hóa `if (!data.user) data.user = { ...data }`; `news-drive-chat`, `tables-automation`,
`core/me-api-test.mjs` dùng `d.user || d`. Chỉ hai bộ của lane này đọc thẳng `data.user`, nên chỉ
hai bộ này lộ ra lệch. Lệch vẫn có thật ở 17 bộ kia, chỉ là bộ kiểm che mất.

## 3. Danh sách ca lệch

Chỉ có **một** ca lệch, là chính cái chết ở bước chuẩn bị. Vá xong thì **toàn bộ 351 ca của hai bộ
đạt ngay lần chạy đầu tiên** — không lộ thêm ca lệch nào phía sau.

| # | Ca | Xử lý |
|---|---|---|
| 1 | Bước chuẩn bị: `data.user.id` của `GET /api/auth/me` (cả hai bộ) | **Đã vá** |

### Đã vá như thế nào

`crates/platform-web/src/auth.rs`, hàm `me`: **trả cả hai hình dạng** — giữ nguyên các trường phẳng
và thêm khoá `user` lồng (cùng nội dung), `nav` vẫn ở cấp gốc. Nhân tiện bổ sung bốn trường
`publicUser` của Node mà `platform_core::User` đã sẵn có nên không tốn truy vấn: `department_id`,
`is_manager`, `managedDeptIds`, `directReportIds`.

**Vì sao trả cả hai chứ không thay hẳn sang hình dạng Node.** Bản vá đầu của tôi thay hẳn, đo xanh
cả ba bộ, nhưng sai: giao diện của chính kho này đọc **phẳng** —
`platform-rust/web/src/stores/auth.js` đặt `user.value = me`, và
`platform-rust/web/src/components/layout/nav.js:27` đọc `auth.user?.nav`. Nặng hơn: bản đã dựng sẵn
trong `platform-rust/web/dist` cũng vậy, mà dựng lại gói đó (đổi băm tên tệp của cả bundle) là việc
ngoài phạm vi một lane và sẽ chọi với 5 lane khác. Tập cha của hai hình dạng là cách duy nhất vừa
đúng hợp đồng Node vừa không phải đụng `web/dist`. Không bộ kiểm nào đòi phản hồi **không có** trường
thừa, nên tập cha vẫn qua cổng. Lane 1 (`gate/hrm-ipm`) tìm ra cùng nguyên nhân gốc và cũng chọn tập
cha — hai lane hội tụ cùng một cách, nên gộp sẽ không chọi nhau về ý.

Các nơi đọc `/api/auth/me` cũng sửa theo, viết **chịu cả hai hình dạng** để không lệ thuộc bên nào
trả kiểu gì — nay là thừa, nhưng để phòng khi lane Nền dọn về đúng hình dạng Node:
`crates/platform-web/src/workspace.html` và `demo.html` (mỗi tệp 2 dòng, `ME = j.user || j`), và
`web/src/stores/auth.js` (thêm hàm `flatUser`, dùng ở 4 chỗ). **Không** dựng lại `web/dist`.

**KHÔNG sửa bộ kiểm.** `core/api-test.mjs:31` giữ nguyên dòng chuẩn hóa — nay nó thành vô hại vì
`data.user` đã có thật.

### ⚠️ Có chạm file lõi dùng chung — cần biết khi gộp

Lane này **có sửa `crates/platform-web/src/auth.rs`**, là file lõi 6 lane cùng đụng. Sửa gọn trong
một hàm duy nhất (`pub async fn me`, khoảng 30 dòng), không đổi chữ ký, không đụng `main.rs`,
`rbac.rs`, `scope.rs`. Hai tệp `.html` và `web/src/stores/auth.js` cũng là tệp dùng chung, mỗi tệp
vài dòng.

**Chồng lấn với lane 1 đã gỡ xong, gộp sạch.** Lane 1 (`gate/hrm-ipm`) **rút hẳn** thay đổi
`/api/auth/me` khỏi nhánh họ, chỉ giữ phần `login` mà lane này không đụng. Nay mỗi nhánh có đúng một
hunk trong `auth.rs`: lane 1 ở `login`, lane 3 ở `me`. Tôi thử gộp khan, **không tạo commit nào**:

```
git merge-tree --write-tree HEAD origin/gate/hrm-ipm   # mã thoát 0, không một xung đột
```

Cây kết quả (`bbd48bc`) có đủ **cả hai** bản vá — `body.insert("user", …)` của lane 3 ở dòng 591 và
`with_user_key` của lane 1 ở dòng 433. Gộp thứ tự nào cũng sạch.

**Việc dọn sau khi gộp (không gấp, lane 1 nêu):** `login` của lane 1 dùng hàm phụ `with_user_key`,
còn `me` của lane này nội tuyến cùng một phép bọc. Gộp xong nên cho `me` dùng lại hàm đó. Không làm
trước khi gộp được vì hàm ấy chưa có trong nhánh này.

Nếu vẫn xung đột thì lấy bản nào cũng được miễn là **có cả khoá `user` lồng lẫn các trường phẳng**;
giữ khối

```rust
let mut body = profile.as_object().cloned().unwrap_or_default();
body.insert("nav".into(), json!(nav));
body.insert("user".into(), profile.clone());
```

## 4. Cố ý để lệch, và vì sao

### ~~`POST /api/auth/login` vẫn trả phẳng — không vá~~ — **LANE 1 ĐÃ VÁ, đã lên `main`**

Khi viết mục này thì cổng Rust còn trả phẳng ở `/api/auth/login`, và lane này cố ý không đụng để không
mở rộng vết sửa trong file lõi ra ba hàm giữa lúc 5 lane khác đang sửa cùng file. **Nay lane 1
(`gate/hrm-ipm`) đã vá và đã gộp vào `main`**, nên mục này hết hiệu lực — gạch 29/12/2026.

Tự kiểm trên `git show origin/main:platform-rust/crates/platform-web/src/auth.rs`: `auth.rs:409` bọc
phản hồi login qua `with_user_key` (`auth.rs:433`) — cùng cách **tập cha** mà lane này dùng cho `me`
(`auth.rs:591`): giữ các trường phẳng cho giao diện, thêm khoá `user` lồng đúng hợp đồng Node. Hai lane
độc lập nhau mà ra cùng một cách, vì cùng bị chặn bởi `web/dist` đọc phẳng.

### Bước 2 `/api/auth/login/2fa`: từ "chưa kiểm" đến **đã vá trên `main`**

Lúc đầu tôi ghi mục này là "chưa kiểm". Nay đã kiểm — lane 1 truy ra, tôi **tự xác minh lại từng điểm**:

- **Không ai đo:** `grep -rln "login/2fa" tests/contract/` ra **0 tệp**. Cả 28 bộ hợp đồng đều không đi
  qua bước 2. Vậy bề mặt này nằm **ngoài** toàn bộ con số của đợt 4, kể cả 351 ca của lane này.
- **Tuyến này là của Rust, không phải Node:** đăng ký ở `account.rs:37`, handler `login_2fa`
  (`account.rs:263-342`) tự `create_session` (dòng 329), ghi `login_history`, ghi kiểm toán;
  `main.rs:410` gộp `account::routes()` **không kèm cờ nào**. Hễ cổng Rust đứng trước thì bước 2 không
  bao giờ rơi xuống Node.
- **Lệch gì (hình dạng TRƯỚC bản vá `0eaffa2`):** Node trả `{user: publicUser(...), nav, backup_remaining}`; Rust trả
  `{id, username, perms}` + `backup_remaining` (chỉ khi dùng mã dự phòng). Thiếu khoá `user` lồng, thiếu
  `nav`, thiếu `full_name`/`title`/`is_admin`/`must_change_password` — **dù bước 1 của chính Rust có trả
  sau bản vá của lane 1**. Chiều lệch là Rust **ít hơn** Node, cùng chiều với phát hiện `publicUser` ở trên.
- **Vì sao không hỏng:** cả hai giao diện **bỏ qua thân phản hồi** của bước 2. Vue
  (`platform-rust/web/src/stores/auth.js:117-124`) gọi xong là `GET /api/auth/me` ngay và dùng kết quả đó,
  chỉ đọc `out?.backup_remaining`. Giao diện Node (`public/js/app.js:170-174`) cũng chỉ đọc
  `r.backup_remaining` rồi `boot()`. Đúng một trường cả hai thật sự đọc, và hai bên trả **giống hệt**.

### Phần đuôi: **đã vá**, và người vá thấy xa hơn hai lane

Tôi có soạn một bản sửa chú thích sai ở `auth.rs:324` ("bước 2 do **Node** kiểm mã và mở phiên") và
định dừng ở đó, vì cả lane 1 lẫn tôi đều kết luận "lệch nhưng không hỏng". **Phiên điều phối đã làm
trước và làm đúng hơn** (`0eaffa2` trên `main`): vừa sửa chú thích, vừa **vá hẳn hình dạng phản hồi** của
bước 2 cho khớp Node. Khi rebase, bản của tôi xung đột và **tôi bỏ bản của mình, lấy bản trên `main`** —
`auth.rs` của nhánh này nay không khác `main` một dòng nào.

Đáng ghi lại **chỗ hai lane cùng hụt**: cả lane 1 và tôi dừng ở "hai giao diện đều bỏ qua thân phản hồi
nên không hỏng" — đúng với **hai giao diện đó**, nhưng đó là lý lẽ "hiện tại không ai đọc", không phải
"hợp đồng đúng". Một lệch hình dạng ở **tuyến xác thực** thì không nên để lại chỉ vì giao diện hiện nay
tình cờ không đọc tới. Bài học cho chính tôi: "không hỏng" và "không cần vá" là hai kết luận khác nhau,
tôi đã nhập hai cái làm một.

Phần vẫn đúng và cần giữ: **bề mặt này nằm ngoài mọi con số của đợt 4**. `login/2fa` không có trong bộ
kiểm nào, nên bản vá `0eaffa2` cũng **chưa được bộ kiểm hợp đồng nào xác nhận** — không phải chê, chỉ là
nói đúng phạm vi: 351 ca của lane này và 404 ca của `core` đều không chạm tới nó.

### Và nay thì bề mặt ấy **đã có số đo** — vẫn thiếu 29 trường

Lane 1 dựng một phép đo riêng cho đúng tuyến không bộ kiểm nào chạm (`buoc2-do.mjs`, chạy qua
`dc-harness.ps1`): Node và cổng Rust trên **cùng một CSDL tạm**, cùng người thử, cùng một bí mật 2 lớp
sinh bằng chính `server/core/security.js`. Kết quả: bước 1 và bước 2 đều 200 ở cả hai bên; phản hồi bước 2
của Node có **43 đường khoá**, của Rust **15**; Rust **thiếu 36**; **0** trường nào Node che mà Rust lộ.

**Tôi tự đếm lại từ mã nguồn, không lấy theo lời**, và ra đúng cùng con số. `publicUser`
(`server/core/routes.js:41-54`) có **35 trường**; `login_2fa` sau `0eaffa2`
(`platform-rust/crates/platform-web/src/account.rs`) trả **7** — `id`, `username`, `full_name`, `title`,
`is_admin`, `perms`, `must_change_password` — bọc trong `with_user_key`. Giao **6** trường (`is_admin`
là trường duy nhất Rust có mà `publicUser` không có), nên **29 trường của Node còn thiếu**; cộng `nav`
(Node lấy từ `navFor`, Rust không trả ở bước 2) và 6 khoá con của nó là **36 đường khoá**, khớp phép đo.

Hai điều cần nói cho đúng phạm vi:

- **Bản vá đóng đúng cái nó nhắm.** `user.must_change_password` nay có ở **cả hai bên**, nên client đọc
  `data.user.must_change_password` sau bước 2 đã thấy cờ. Lớp lệch từng gây 403 hàng loạt ở bước 1 nay
  đóng ở cả bước 2, và khoá `user` lồng đã có mặt.
- **Nhưng "trả đúng hình dạng Node" là nói quá.** Còn thiếu `roles`, `roleNames`, `department_id`,
  `department_name`, `managedDeptIds`, `is_manager`, `must_setup_2fa`, `twofa_enabled`, `twofa_required`,
  `email`, `phone` và phần còn lại của nhóm `publicUser`, cùng toàn bộ `nav`. Cùng **một lớp lệch** với
  nhóm `publicUser` ở mục ngay dưới đây, chỉ khác là ở bước 2 nó rộng hơn.

Phép đo này **không phải cổng gate**: nó là một phép đo thủ công, lặp lại được, dụng cụ nằm trong thư mục
ghi chú chung — không ai chạy nó tự động. Nên câu ở trên vẫn giữ nguyên: `0eaffa2` chưa được bộ kiểm hợp
đồng nào xác nhận. Cái đổi là "chưa ai đo" đã hết đúng.

### `publicUser` của Node còn **21 trường** cổng Rust chưa trả ở `/api/auth/me` — **không vá**

Lúc đầu tôi ghi "~20 trường". Nay đếm chính xác: `publicUser` (`server/core/routes.js:41-54`) có
**35 trường**; khối `profile` của `me` trong `auth.rs` trả **15**, giao nhau **14** (`is_admin` là trường duy
nhất Rust có mà Node không có), nên còn thiếu **21**:

`account_type`, `avatar_color`, `avatar_url`, `birth_date`, `department_name`, `email`, `guest_org`,
`hide_birth_date`, `hide_email`, `hide_phone`, `job_group`, `last_login_at`, `manager_id`,
`must_setup_2fa`, `phone`, `position_id`, `position_name`, `roleNames`, `roles`, `twofa_enabled`,
`twofa_required`.

**Cách đếm 35 cho đúng — đừng đếm bằng `grep`.** Con số 35 ở trên lấy bằng cách **chạy thật**
`publicUser` với một đối tượng giả rồi `Object.keys`. Ai đếm bằng regex quét `tên:` sẽ ra **36**, vì bắt
nhầm chữ `true` trong `hide_birth_date: ... === undefined ? true : ...`. Bẫy này lặp ở bất cứ khối JS nào
có toán tử ba ngôi. Hai chuyện đáng ghi kèm, vì chúng làm cảnh báo này có sức nặng:

- Lần đầu **lane 1 đếm đúng kiểu đó và ra 36**. Giữ tên ở đây là cố ý: cái bẫy bắt được cả một phiên
  đang chủ ý đo đạc cẩn thận, nên nó đáng sợ chứ không đáng chê.
- Regex đầu tiên của **chính tôi** thoát bẫy **chỉ vì tình cờ** đòi phải có `{` hoặc `,` đứng ngay trước
  tên khoá — **may chứ không phải cẩn thận**. Một quy tắc đếm đúng vì tình cờ thì lần sau viết lỏng hơn
  một chút là sai.

Chú thích trong `account.rs` có con số đúng nhưng **không có cái bẫy này**; ai đếm lại ngay tại đó bằng
`grep` vẫn sẽ ra 36 và tưởng chú thích sai. Đó là tệp của lane Nền nên không sửa ở đây — ghi lại tại chỗ này
để ai gặp lại còn có chỗ đối chiếu.

Lần ghi trước sót `manager_id`. **Đừng nhầm con số này với 29 trường của bước 2** ở mục trên: cùng một
nhóm `publicUser`, nhưng hai bề mặt khác nhau — `me` trả 15 trường nên thiếu 21, `login_2fa` trả 7 nên
thiếu 29. Chiều lệch ở cả hai đều là Rust trả **ít hơn** Node.

Không ca nào của ba bộ đã đo (`recruit-training`, `training`, `core`) đòi các trường này — chỗ duy
nhất chạm tới là `core/api-test.mjs:349` đọc `data.user.department_id`, và trường đó nay đã có. Thêm
cả 21 trường sẽ cần truy vấn phòng ban, chức danh, ảnh đại diện, 2FA — một việc của lane Nền, không
phải của lane này, và làm ở đây thì vết sửa trong `auth.rs` to hẳn lên. Ghi lại, không làm.

**Đừng đọc nhầm mấy cờ `twofa_*` thành lỗ hổng.** Thiếu ba trường `twofa_enabled`, `twofa_required`,
`must_setup_2fa` trong phản hồi chỉ là thiếu trường **hiển thị**, không phải thiếu phép kiểm: cổng
Rust vẫn chặn ở phía máy chủ trong `gate_decision` (`auth.rs:191`) — tài khoản còn nợ bật xác thực
hai lớp thì mọi tuyến `/api/*` ngoài `/api/auth/*`, `/api/me/2fa/*` và `/api/me/security` đều bị từ
chối, và có ca kiểm đơn vị cho đúng việc đó (`auth.rs:738-739`). Giao diện vì thế hỏi
`/api/me/security` thay vì đọc cờ trong `/api/auth/me`. Cũng vậy với `must_change_password`: nó có
trong phản hồi, nhưng phép chặn thật nằm ở cùng chỗ, không phụ thuộc giao diện có đọc cờ hay không.

## 5. Một cảnh báo lỗi thời đã gạch ở `docs/HRM-H3.md`

Lane 1 chỉ ra rằng `platform-rust/docs/HRM-H3.md` mục "Việc cần lane Nền xử lý" còn hai cảnh báo
**lỗi thời** nói cổng Rust thiếu phép kiểm. Đọc cùng mục 4 của báo cáo này (liệt kê các cờ `twofa_*`
chưa trả) thì hai chỗ cộng lại dễ ra kết luận sai hơn một chỗ — và đây là kho **công khai**. Tôi kiểm
mã rồi gạch cả hai, không xóa dòng cũ mà để nguyên có gạch kèm lý do:

- Mục 1 "đăng nhập qua cổng bỏ qua 2FA" — **sai hẳn**: `auth.rs:326-363` kiểm `users.totp_secret`, ghi
  `login_challenges` và trả `{twofa_required, challenge}` thay vì mở phiên (WAVE 8.7).
- Mục 2 "đổi mật khẩu bắt buộc" — **đúng một nửa**: login vẫn trả phẳng (còn thật, lane 1 đang xử lý),
  nhưng vế "route Rust cũng không chặn" là sai: `gate_decision` (`auth.rs:188`) trả
  `MUST_CHANGE_PASSWORD`. Chính nhánh ấy gây ra các ca 403 lane 1 gặp ở `hrm`/`ipm-gpmb`, tức có bằng
  chứng đo được chứ không chỉ đọc mã.

- Mục 2 "đổi mật khẩu bắt buộc" — lần gạch đầu chỉ bỏ được vế "route Rust không chặn"; **nay gạch
  nốt vế còn lại** vì bản vá `login` của lane 1 đã lên `main`: `auth.rs:409` + `with_user_key`
  (`auth.rs:433`) khiến `data.user.must_change_password` đọc được. Tự kiểm bằng
  `git show origin/main:...auth.rs`, không chép lời ai.
- Mục 3 "gateway không boot trên DB do Node mới tạo" — **đã xử lý**, gạch sau khi lane 1 đưa bằng
  chứng. `platform-core/src/migrate.rs` không dùng `sqlx::migrate!().run()` mà tự quản
  `_sqlx_migrations`, bỏ qua đúng hai lỗi lành tính `"duplicate column name"` / `"already exists"` khi
  áp migration chưa ghi nhận (`is_benign`, `apply_tolerant`), mọi lỗi khác vẫn nổi lên.
  **Tôi đo lại trên chính nhật ký các lượt gate của mình chứ không chép số của lane 1**: `gate-mod.ps1`
  chạy đúng kịch bản đó — Node tạo + gieo `app.db` trước, Rust lên sau trên cùng tệp, không có bước
  bỏ cột trùng nào. Mọi lượt: `rust.err.log` rỗng, **52** dòng "đã áp migration" từ 1 (node core) tới
  701 (goi7 du an dat dai), **0** lần `dep_mode` hay `duplicate column`, cổng lên bình thường. Trùng
  khít số lane 1 đo bằng bộ dựng riêng của họ — hai phép đo độc lập.
  Không ghi "vá từ WAVE nào" vì **không ai truy được** bộ chạy khoan dung có trước hay sau 14/12.

`HRM-H3.md` không thuộc lane nào trong đợt này và không nhánh lane nào đang sửa nó (đã kiểm bằng
`git diff --name-only origin/main origin/gate/*`), nên sửa ở đây không chọi ai. Đây là **sửa tài liệu,
không động mã**, và theo hướng an toàn: nói rằng phép kiểm **có** tồn tại. Mục 3 (migration trùng cột)
tôi không đụng vì chưa kiểm.

## 6. Ghi chú vận hành

Ba cái vấp của lượt chạy, ghi lại cho lane sau:

1. Worktree mới **chưa có `node_modules`**, nên lượt chạy đầu hỏng ngay với
   `Error: Cannot find module 'express'`, còn gate thì báo "Node KHONG len duoc sau 150 giay" —
   thông điệp này dễ làm tưởng cổng Rust hỏng. Chạy `npm ci` trong worktree trước (114 gói, 3 giây).
2. **Đụng cổng mà gate không phát hiện ra — nay ĐÃ VÁ trên `main`.** Một lượt của tôi có tiến trình lạ đang giữ 8415; Node
   của gate chết với `EADDRINUSE` nhưng `Wait-Up` vẫn thấy `/api/meta` trả lời — của **máy chủ
   người khác** — nên chạy tiếp và hỏng ở bước chuẩn bị với
   `[prep] Khong dang nhap duoc admin: Tên đăng nhập hoặc mật khẩu không đúng (còn 3 lần thử)`.
   Triệu chứng trông như lỗi mật khẩu, thật ra là lỗi cổng. Phiên điều phối đã chặn ở `cc8197a`
   ("bay thu bay", bắt từ báo cáo này): script dừng ngay nếu thấy ai đang nghe trên cặp cổng.
3. **16 tệp thử rơi vào `data/uploads` của worktree này** ở các lượt chạy bằng bộ gate cũ (đúng cái
   bẫy `UPLOAD_DIR` của lane 6). Đây là `data/` của worktree `CloneBase-g3`, tạo hôm nay 28/12 và
   trước đó không có tệp nào, **không phải `data/` thật của kho chính** — `D:\code banqlda\CloneBase\data`
   vẫn chỉ có 2 mục và `app.db` vẫn mốc 16/12. Thư mục này nằm trong `.gitignore` nên không lên Git.
   Tôi **để nguyên 16 tệp, không xóa** — xóa dữ liệu là việc để HCTH quyết. Các lượt đo lại bằng bộ
   gate đã vá không ghi thêm tệp nào (vẫn đúng 16).

4. **`core` có hai ca chạy đua, không phải lỗi bản port.** Một lượt `core` ra 402/2 với
   `thân yêu cầu ghi đè tham số URL :: {"ok":true,"updated":0}` và
   `bộ lọc rỗng: đánh dấu hết :: {"ok":true,"updated":2}`
   (`tests/contract/core/notifications.mjs:89,93`). Lượt kế tiếp, cùng bản dựng, ra lại **404/0**.
   Hai ca này gọi `/api/notifications/read-filtered` ngay sau `mention()`: thông báo chưa kịp sinh
   thì lượt trước đếm 0, lượt sau đánh dấu 2. Tôi **không sửa bộ kiểm**, chỉ ghi lại — ai thấy
   `core` ra 402/2 thì chạy lại trước khi kết luận.

Lần dựng đầu trong worktree mới mất **21 phút 29 giây** (`build.ps1 build -p platform-web -j 2`).
