# Đợt 4 — lane 4: `timeoff-attendance` + `attendance` qua cổng Rust

Đo ngày 28/12/2026, worktree `CloneBase-g4`, nhánh `gate/attendance`, cổng riêng **8417 (Node) / 8418
(Rust)**. Không lần chạy nào chạm cổng 8080/8081 hay `data/app.db` thật.

Lệnh đo (đúng như đã chạy, mỗi lần một CSDL tạm mới):

```
.\scripts\gate-mod.ps1 -Suites attendance -NodePort 8417 -RustPort 8418 -Repo "D:\code banqlda\CloneBase-g4"
.\scripts\gate-mod.ps1 -Suites attendance -NodePort 8417 -RustPort 8418 -Repo "D:\code banqlda\CloneBase-g4" -NodeControl
```

`-Suites attendance` chọn **cả hai** bộ trong một lượt, vì `run.mjs:57` khớp theo `modules` của
`suite.json`: `timeoff-attendance/suite.json` khai `["timeoff","attendance"]`. Đây đúng là cặp của lane
này, và bản đồ cổng cũng đo chúng cùng nhau, nên không có chuyện nhiễm bẩn chéo sang bộ của lane khác.

## 1. Số thật

| Bộ | Node (đối chiếu) | Rust — trước khi vá | Rust — sau khi vá (2 lần chạy) |
|---|---|---|---|
| `timeoff-attendance` | **171 đạt / 0 lỗi** (3,5 s) | **0 đạt / 0 lỗi — chết, mã `3221226505`** | **171 / 0** (11,9 s rồi 11,8 s) |
| `attendance` | **50 / 0** (1,5 s) | **0 / 0 — chết, mã `1`** | **50 / 0** (9,8 s rồi 9,9 s) |

Đạt chỉ tiêu: `timeoff-attendance` 171/0, `attendance` 50/0 qua cổng Rust, khớp Node **từng ca**.
Không còn ca lệch nào. Chạy lại lần hai ra đúng con số — không phải may một lần.

## 2. Vì sao kịch bản chết — nói bằng lời

Một nguyên nhân duy nhất, và nó **là lỗi của bản port**, không phải lỗi của bộ kiểm:

`POST /api/auth/login` của bản Rust trả về một đối tượng **phẳng**
(`{id, username, full_name, title, is_admin, perms, must_change_password}`), trong khi bản Node
(`server/core/routes.js`) trả `{ user: publicUser(user), nav }` — tức **có bọc khoá `user`**.

Cả hai bộ của lane này đi chung `tests/contract/timeoff-attendance/tlib.mjs`, dòng 38:

```js
if (r.data.user.must_change_password) {
```

Qua cổng Rust `r.data.user` là `undefined`, nên dòng này ném `TypeError: Cannot read properties of
undefined (reading 'must_change_password')` **ngay lần đăng nhập đầu tiên** của kịch bản — trước khi in
được ca nào. Vì vậy bản đồ cổng ghi "0 đạt / 0 lỗi, chưa rõ lệch gì": kịch bản chưa kịp chạy ca nào cả.

Dòng 42 ngay sau đó (`c.user = r.data.user`) cũng sẽ hỏng cùng kiểu, và bộ `attendance` còn đọc
`st.user.id` ở phép kiểm `/punches?user_id=…`.

Hậu quả sâu hơn (nếu kịch bản không chết ở đây mà bỏ qua được): không ai đổi mật khẩu, tài khoản còn
`must_change_password = 1`, nên cổng chung trả **403 `MUST_CHANGE_PASSWORD`** cho mọi tuyến `/api/*`
ngoài `/api/auth/*`. Đó cũng là nguyên nhân thật của mấy bộ khác trong mục B của `BAN-DO-CONG.md`.

### Mã `3221226505` (`0xC0000409`) KHÔNG phải nguyên nhân — nó là tiếng động lúc tắt tiến trình

Bản giao việc lưu ý mã này cũng xuất hiện trên chính Node ở `docs-esign/test-events.mjs`, nên có thể là
lỗi kịch bản trên Windows. Ở lane này thì **không phải thế**, và đây là bằng chứng:

1. **Hai bộ chết vì cùng một dòng, cùng một `TypeError`, nhưng mã thoát khác nhau** — `attendance` ra
   mã `1`, `timeoff-attendance` ra `3221226505`. Cùng một lỗi mà hai mã thoát ⇒ mã thoát là sản phẩm
   của đường tắt tiến trình, không phải một sự cố riêng.
2. **Dòng libuv nằm SAU vết ngăn xếp trong nhật ký**, không phải trước:
   `Assertion failed: !(handle->flags & UV_HANDLE_CLOSING), file src\win\async.c, line 94` in ra sau
   `TypeError … at login (tlib.mjs:38:19)`. Tức Node đã ném lỗi chưa bắt rồi mới gục khi dọn vòng lặp
   sự kiện với các kết nối `fetch` còn mở.
3. **Vá đúng hình dạng phản hồi đăng nhập là hết sạch** — hai lượt chạy liên tiếp sau khi vá không còn
   mã `0xC0000409`, không còn mã `1`, và ra đủ 221 ca.

Nói gọn: `0xC0000409` ở lane này là **triệu chứng**, còn **bệnh** là bản Rust trả thiếu khoá `user`.
Không có lỗi kịch bản nào để ghi nhận ở hai bộ này. (Trường hợp `docs-esign` trên Node là việc của lane
khác, không suy ra được từ đây.)

## 3. Đã vá gì

**Không sửa một dòng nào** trong `crates/platform-web/src/{attendance.rs,attendance/,timeoff.rs,timeoff/}`.
Hai phân hệ chấm công và nghỉ phép **không có ca lệch nào** — toàn bộ 221 ca khớp Node ngay khi đăng nhập
trả đúng hình dạng.

Bản vá nằm ở **`crates/platform-web/src/auth.rs`** (thêm khoá `user` lồng vào phản hồi của `login` và
`me`, **giữ nguyên các trường phẳng** cho giao diện Vue). Đó là **file lõi dùng chung và là việc của
lane 1** (`gate/hrm-ipm`), đã được lane 1 viết sẵn và ghi chú trước cho các lane khác đừng đụng vào.

👉 **Lane này mượn đúng bản vá của lane 1 để đo, rồi hoàn nguyên — nhánh `gate/attendance` KHÔNG chứa
bản vá đó.** Vì vậy:

- Con số 171/0 và 50/0 ở trên là **số đo thật**, nhưng chỉ ra được khi **nhánh của lane 1 đã hợp nhất**.
- Chạy hai bộ này trên `main` hoặc trên `gate/attendance` lúc chưa có bản vá của lane 1 thì vẫn chết
  đúng như bản đồ cổng ghi.
- Khi lane 1 hợp nhất xong, hai bộ này **không cần ai làm gì thêm**: chạy lại để xác nhận là đủ.

Nói cách khác, lane 4 kết luận: **`timeoff-attendance` và `attendance` không nợ gì bản port**; chúng chỉ
là nạn nhân của lệch hình dạng phản hồi đăng nhập.

## 4. Bẫy môi trường (các lane khác gặp sẽ mất thời gian y hệt)

Worktree mới **không có `node_modules`** (nó nằm trong `.gitignore`), nên `gate-mod.ps1` treo ở bước
"Node san sang": `server/index.js` chết ngay với `Cannot find module 'express'`, mà `Wait-Up` cứ thử lại
tới hết `-BootTimeoutSec`. Chạy `npm ci` trong worktree trước khi gọi script.

## 5. Trạng thái cổng

- `.\build.ps1 build -p platform-web -j 2` — xanh.
- `.\build.ps1 test -j 2` — xanh: 26 đạt / 0 lỗi, 417 đạt / 0 lỗi / 1 bỏ qua.
- Nhánh `gate/attendance` đã đẩy.
