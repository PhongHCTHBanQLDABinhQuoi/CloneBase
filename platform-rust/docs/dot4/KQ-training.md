# Đợt 4 — Lane 3: `recruit-training` + `training`

Nhánh `gate/training`, worktree `D:\code banqlda\CloneBase-g3`, cổng riêng **8415 / 8416**.
Không lần chạy nào chạm cổng 8080/8081 hay `data/app.db` thật.

## 1. Số thật, cả hai lần chạy

Đo bằng `platform-rust/scripts/gate-mod.ps1`, mỗi lần gọi một CSDL tạm mới, hai chiều
(một lượt qua cổng Rust bật cả 29 phân hệ + 6 nhóm lõi, một lượt `-NodeControl` thẳng vào Node).

| Bộ | Node (đối chiếu) | Rust (qua cổng) | Trước khi vá (bản đồ 28/12) |
|---|---|---|---|
| `recruit-training` | **249 đạt / 0 lỗi** (5,3 s) | **249 đạt / 0 lỗi** (22,3 s) | chết, mã thoát 2 |
| `training` | **102 đạt / 0 lỗi** (2,8 s) | **102 đạt / 0 lỗi** (15,0 s) | chết, mã thoát 2 |

Bộ `core` chạy lại để kiểm tra việc sửa file lõi không phá gì: **404 đạt / 0 lỗi** qua cổng Rust —
đúng bằng con số trong `BAN-DO-CONG.md`.

`build.ps1 build -p platform-web` xanh. `build.ps1 test -j 2` xanh: **26 + 417 đạt, 0 lỗi, 1 bỏ qua**.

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

`crates/platform-web/src/auth.rs`, hàm `me`: gói thông tin người dùng vào trường `user`, để `nav`
làm trường anh em ở cấp gốc — đúng hình dạng Node. Nhân tiện bổ sung bốn trường `publicUser` của Node
mà `platform_core::User` đã sẵn có nên không tốn truy vấn: `department_id`, `is_manager`,
`managedDeptIds`, `directReportIds`.

Hai trang giao diện của chính cổng Rust đọc `/api/auth/me` nên sửa theo, mỗi trang hai chỗ, đổi
`ME = j` thành `ME = j.user || j`: `crates/platform-web/src/workspace.html`,
`crates/platform-web/src/demo.html`. Viết chịu cả hai hình dạng để trang không hỏng nếu cổng đổi lại.

**KHÔNG sửa bộ kiểm.** `core/api-test.mjs:31` giữ nguyên dòng chuẩn hóa — nay nó thành vô hại vì
`data.user` đã có thật.

### ⚠️ Có chạm file lõi dùng chung — cần biết khi gộp

Lane này **có sửa `crates/platform-web/src/auth.rs`**, là file lõi 6 lane cùng đụng. Sửa gọn trong
một hàm duy nhất (`pub async fn me`, khoảng 20 dòng), không đổi chữ ký, không đụng `main.rs`,
`rbac.rs`, `scope.rs`. Hai tệp `.html` cũng là tệp dùng chung của `platform-web`, mỗi tệp đổi hai
dòng. Khi gộp mà xung đột thì lấy cả khối `Json(json!({ "user": { … }, "nav": nav }))`.

## 4. Cố ý để lệch, và vì sao

### `POST /api/auth/login` vẫn trả phẳng — **không vá**, để lane Nền quyết

Node trả `{ user: publicUser(user), nav }` ở cả `/api/auth/login` (`routes.js:94`) và
`/api/auth/login/2fa` (`routes.js:109`). Cổng Rust vẫn trả phẳng
`{ id, username, full_name, title, is_admin, perms, must_change_password }`.

Không bộ kiểm nào của lane này đọc hình dạng đó (chúng chỉ dùng `/api/auth/me`), và 28 bộ kiểm đều
đã viết chịu cả hai (`(r.data.user || r.data).must_change_password`). Nên vá nó **không làm đổi một
con số nào** nhưng lại mở rộng vết sửa trong file lõi ra ba hàm, giữa lúc 5 lane khác đang sửa cùng
file. Ghi lại để lane Nền làm một lượt cho gọn.

### `publicUser` của Node còn ~20 trường cổng Rust chưa trả — **không vá**

Trường `user` của Node còn `email`, `phone`, `department_name`, `position_id`, `position_name`,
`job_group`, `avatar_color`, `avatar_url`, `roles`, `roleNames`, `last_login_at`, `hide_phone`,
`hide_email`, `birth_date`, `hide_birth_date`, `twofa_enabled`, `twofa_required`, `must_setup_2fa`,
`account_type`, `guest_org`. Cổng Rust chưa trả.

Không ca nào của ba bộ đã đo (`recruit-training`, `training`, `core`) đòi các trường này — chỗ duy
nhất chạm tới là `core/api-test.mjs:349` đọc `data.user.department_id`, và trường đó nay đã có. Thêm
cả 20 trường sẽ cần truy vấn phòng ban, chức danh, ảnh đại diện, 2FA — một việc của lane Nền, không
phải của lane này, và làm ở đây thì vết sửa trong `auth.rs` to hẳn lên. Ghi lại, không làm.

## 5. Ghi chú vận hành

Worktree mới **chưa có `node_modules`**, nên lượt chạy đầu hỏng ngay với
`Error: Cannot find module 'express'` và gate báo "Node KHONG len duoc sau 150 giay" — thông điệp
này dễ làm tưởng cổng hỏng. Chạy `npm ci` trong worktree trước (114 gói, 3 giây).

Lần dựng đầu trong worktree mới mất **21 phút 29 giây** (`build.ps1 build -p platform-web -j 2`).
