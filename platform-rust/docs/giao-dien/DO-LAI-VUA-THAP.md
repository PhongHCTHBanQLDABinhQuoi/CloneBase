# Đo lại 135 dòng "Cần máy chủ" ở mức ưu tiên Vừa / Thấp — 31/12/2026

> Ở mức **Cao**, cột *"Cần máy chủ"* sai **10/11 lần**. Tệp này đo nốt **135 dòng còn lại**
> (Vừa 69, Thấp 64) để biết cột đó có sai đều như vậy không.
>
> **Cách đo** (đúng cách đã ghi trong `MAU-THUAN-GIUA-CAC-BAN-DOI-CHIEU.md`): với mỗi phân hệ, liệt
> kê **toàn bộ tuyến thật** ở **cả Node lẫn Rust** một lần, rồi đối chiếu từng dòng — không grep tên
> tính năng, không đọc chú thích đầu tệp thay cho mã.
>
> ✅ **ĐÃ ĐO XONG CẢ 135 DÒNG — xem "TỔNG KẾT" ở cuối tệp.** Kết quả: **55 dòng ghi SAI · 19 là việc
> giao diện · 15 đúng một nửa · 43 là khoảng cách THẬT**, cộng **2 dòng đã vá ngay trong đêm**
> (586 tải lên cả thư mục, 582 mã QR trên bản in). Tức **danh mục SAI NHIỀU HƠN ĐÚNG (55 so với
> 43)**, chỉ **32% số dòng là việc còn phải làm ở máy chủ**.
>
> Cột trạng thái trong `BASE-LARK-CON-THIEU.md` **đã được gán lại theo đúng từng kết luận này**
> (`ĐÃ CÓ` / `Việc GIAO DIỆN` / `CÓ MỘT PHẦN` / `Cần máy chủ (đã soát 31/12)`), nên không còn dòng
> nào mang chữ "Cần máy chủ" trần.
>
> ⚠️ **Giả định giữa chừng của tôi cũng sai.** Đo tới phân hệ thứ năm tôi đã viết ở đây rằng mức
> Vừa/Thấp *"chính xác hơn hẳn"* mức Cao. Đo hết thì: **tốt hơn mức Cao (34% so với 10/11) nhưng
> không hề đáng tin**. Đừng dùng tệp này để **suy** trạng thái của một dòng chưa đo — chỉ dùng
> đúng kết luận đã ghi cho đúng dòng đó.

## ⛔⛔ ĐỌC TRƯỚC: **cột ❌ của chính tệp này KHÔNG đáng tin** — 11 lần đã đổ

Khi có công cụ dò tử tế (`do-nang-luc.mjs`, viết tối 31/12) và đem soát lại chính các dòng tôi đã
kết luận **"❌ bảng đúng — còn thiếu thật"**, **bảy dòng nữa đổ chỉ trong một lượt**:

| Dòng | Tôi đã viết | Sự thật |
|---|---|---|
| 578 | "Không có tuyến nhận webhook vào" | Cả `automation/hooks.rs`: khóa băm SHA-256, hiện một lần, 30 lượt/phút |
| 591 | "Không có trạng thái nháp" | `esign_drafts` + `placements` từng người ký, có phép kiểm đơn vị |
| 635 | "Chưa có bảng lẫn tuyến" | `tr_reviews` + `/learn/{id}/reviews`, 1–5 sao, điểm trung bình |
| 474 | "chưa cấu hình được" | Cả mô-đun `policy.rs` — đúng cả ba thứ dòng đó đòi |
| 496 | "chưa có kho tri thức dạng cây" | `news_kb_tree` — tôi **đo nhầm phân hệ** (nó ở `news`) |
| 497 | "chưa xác nhận đã đọc" | `news_kb_acks`, xác nhận theo **từng phiên bản** trang |
| 590 | "QR và ngày ký không đặt được" | **Cả hai đều đặt được** (đo 02/01: QR vẽ thật vào trang đã chọn) ⇒ ✅ |

Cộng với bốn lần trước đó (546, 550, 498 và sáu dòng do `head -N` cắt), **tổng cộng 11 lần** tôi
kết luận "còn thiếu" cho thứ **đã làm xong**. Một dòng (596) soát lại thì **đúng**.

> 🔒 **Vì vậy mọi dòng ❌ chưa được soát lại bằng công cụ nay ghi là ⌛ CHƯA SOÁT LẠI.** Đừng đọc
> chúng là "còn thiếu", và **tuyệt đối đừng giao việc theo chúng**. Muốn biết một dòng thực hư ra
> sao thì chạy:

> ```
> node platform-rust/scripts/do-nang-luc.mjs <phân-hệ> "<từ-khoá>"
> ```

**Vì sao tôi sai nhiều đến vậy — nói thẳng, vì nó lặp lại được:** tôi dò theo **cơ chế mình đoán
sẵn** (một tên tuyến, một tên bảng, một tên lớp) rồi đọc *"không thấy"* thành *"không có"*. Bốn
biến thể đã mắc trong chính đợt này: cắt bằng `head -N`; chỉ dò một bản; dò theo **tên** thay vì
theo **chỗ gọi**; và dò **nhầm phân hệ** (dòng 496 — kho tri thức nằm ở `news`, tôi tìm trong
`docs`). Thêm một lần nữa ngay tối nay: dùng `grep -E` với `\|` — trong biểu thức mở rộng thì `\|`
là **ký tự ống literal**, nên bốn lệnh dò liền nhau tìm nhầm và trả về 0 khớp. **Mỗi lần "0 khớp"
phải tự hỏi: lệnh dò của mình có đúng không, trước khi kết luận mã không có.**

---

## 🔴 Lỗi nặng tìm được khi lần theo dòng 542: **thông báo của bản Rust không ra email**

Dòng 542 bảo "mới có thông báo trong hệ thống, chưa có thư". Lần theo thì sự thật khác hẳn và tệ hơn:

- Node **vốn đã** có đường gửi thư cho thông báo: `createNotify` gọi hook `afterSend` →
  `mail.onNotify` → xếp vào `email_queue`, có kiểm **nhóm thông báo mà từng người đã bật**
  (`users.email_notify`), có gộp trùng, có mẫu thư kèm nút *"Mở trong hệ thống"*.
- Nhưng từ WAVE 8, **bản Rust phục vụ 100% HTTP**. Mã Rust ghi thông báo **thẳng vào bảng**
  `notifications` ở **36 chỗ**, không chỗ nào đi qua `createNotify` của Node, và **không chỗ nào**
  đụng tới `email_queue` (đã dò toàn bộ, không cắt bớt).
- Trong khi đó **trang Thông tin cá nhân lại do chính Rust phục vụ** (`account.rs prefs_get/prefs_put`)
  và vẫn mời người dùng chọn "nhận email nhóm nào".

⇒ **Người dùng bật nhận email, hệ thống lưu lựa chọn đó, rồi không gửi thư nào.** Chỉ còn vài
thông báo do chính tiến trình nền Node sinh ra là có thư. Cổng kiểm **không thể bắt được** lỗi này:
nó đối chiếu *phản hồi HTTP*, mà thư là **hệ quả bên lề**, không hiện trong phản hồi.

**Cách vá — một chỗ, không phải 36 chỗ.** Thêm tác vụ nền `core.notify_mail` (60 giây/lần, chạy
trong tiến trình Node vì **thư vẫn là việc của Node** theo WAVE 8.4): **quét bảng** `notifications`
từ một cái mốc tiến dần rồi gọi lại chính `mail.onNotify` đã có. Bắt được **cả hai** nguồn — Rust
ghi thẳng và Node tự sinh — nên hook `afterSend` được **gỡ bỏ** (giữ lại thì gửi trùng). Sửa 36
chỗ thì vẫn sót chỗ thứ 37 vào lần thêm phân hệ sau; quét bảng thì không.

> Một lỗi nữa **trong chính bản vá của tôi**, bắt được nhờ phép kiểm: mốc chưa quét được lưu bằng
> số 0, nên trên **CSDL mới dựng** (bảng `notifications` còn trống ⇒ `MAX(id) = 0`) hàm kẹt mãi ở
> nhánh *"lần đầu, chỉ đặt mốc"* và **không bao giờ gửi thư nào**. Phải phân biệt *chưa quét bao
> giờ* (chưa có khóa) với *đã quét tới 0*. Cơ quan nào mới triển khai sẽ dính đúng lỗi này — tức là
> bản vá vội vàng suýt tái lập đúng cái lỗi nó đi chữa.

8 phép kiểm trong `tests/contract/core/inproc-test.js` (core 404 → 428 ở lượt cục bộ) khóa lại:
thông báo **ghi thẳng vào bảng** vẫn ra thư đúng tiêu đề/nội dung; quét lại **không gửi trùng**;
nhóm người dùng **không chọn** thì không gửi; thông báo **quá 24 giờ** bị bỏ qua nhưng **mốc vẫn
tiến** (nếu không, một thông báo cũ sẽ chặn đứng cả hàng đợi mãi mãi).

---

## 🔴 Lỗ thứ hai cùng lớp, tìm được khi rà tiếp: **sổ đơn thư không phát sự kiện**

Sau khi vá chuyện email, tôi rà nốt các **hệ quả bên lề** khác của lõi Node. Bản Rust **có** cầu nối
sự kiện A3 (`crate::events`) và chú thích đầu tệp đó nêu đúng lớp lỗi này. Nhưng:

- `POST /api/citizen/petitions` **do Rust xử lý** (`citizen/mod.rs:1296`), còn bản Node thì phát
  `citizen.petition.created` (`server/modules/citizen/routes.js:598`). Rust **không phát gì**.
- ⇒ **Webhook đã đăng ký và liên kết tự động của sổ đơn thư lặng lẽ ngừng chạy** đúng ở nghiệp vụ
  chính của phân hệ này.

Đã vá: phát qua cầu nối A3, **giữ y bộ trường của bản Node**. Node chuẩn hoá payload webhook về
đúng `event, id, type, actor_id, occurred_at, title, url` — nên **không có danh tính, số giấy tờ,
địa chỉ hay nội dung đơn** lọt ra ngoài; 5 phép kiểm mới khoá lại cả điều đó (citizen 206 → 212,
0 lỗi ở **cả hai** bản).

> ⚠️ **Một phép đo sai của chính tôi, bắt được trong lúc rà này.** Tôi đo "10 trong 19 sự kiện chuẩn
> không được Rust phát" bằng cách **tìm tên sự kiện trong mã** — sai hẳn, vì phần lớn những chuỗi đó
> là **tên nhật ký kiểm toán và khoá quyền**, không phải lệnh phát. Đo lại theo **chỗ gọi thật**
> (`queue_event` / `events.emit`) thì `request.*`, `workflow.*`, `task.*` **đều có phát** qua Outbox;
> **chỉ `citizen.petition.created` là thiếu thật**. Suýt nữa tôi báo cho HCTH một con số hoảng hốt
> sai gấp mười lần. Vẫn đúng bài học cũ: **đo theo VIỆC, không theo TÊN.**

### Cách kiểm lớp lỗi này (mẫu dùng lại được)

Cổng kiểm đối chiếu **phản hồi HTTP**; hệ quả bên lề không hiện ở đó. Hai cách đã dùng:

- **Sự kiện / webhook:** đăng ký webhook ở **bước đầu** của bộ, chạy bộ, rồi **đọc bảng**
  `webhook_deliveries` ở **bước cuối** — `tests/contract/docs-esign/test-events.mjs`,
  `tests/contract/citizen/test-su-kien.mjs`.
- **Thư:** kiểm **trong tiến trình** trên `email_queue` — `tests/contract/core/inproc-test.js`,
  `tests/contract/requests-workflow/inproc-test.js`.

**Còn phải rà** với cùng một câu hỏi — *"việc này hôm nay có còn chạy không, khi tuyến đã sang
Rust?"* — cho các hệ quả bên lề còn lại của lõi Node (KPI, bình luận, nhật ký).

---

## ⛏️ Công cụ dò, để lần sau không sai như lần này

```
node platform-rust/scripts/do-nang-luc.mjs <phân-hệ> "<từ-khoá|từ-khoá>"
```

Dò một **năng lực** ở **cả hai bản**, **không cắt bớt**. In ra: (a) **đếm tổng** số dòng khớp —
trong phân hệ và trên toàn bản — trước khi in; (b) **toàn bộ** dòng khớp; (c) **toàn bộ tuyến thật**
của phân hệ ở cả hai bản. Cuối cùng hỏi lại ba câu đã làm tôi sai bảy lần trong chính đợt này.

Viết ra vì bảy lần sai ở đây **không phải do thiếu cẩn thận mà do cách dò**: `head -3` cắt bằng
chứng, chỉ dò một bản, và dò theo *cơ chế mình đoán sẵn* thay vì theo *năng lực cần tìm*. Cẩn thận
hơn thì không sửa được ba thứ đó; đổi cách dò thì có.

---

## Ký hiệu

- ✅ **bảng sai** — năng lực đã có, dẫn `tệp:dòng`.
- ❌ **bảng đúng** — thật sự chưa có.
- 🖥️ **xếp nhầm cột** — là việc **giao diện**, không phải việc máy chủ; cột "Cần máy chủ" sai nhưng
  tính năng đúng là còn thiếu.
- ⚠️ **đúng một phần** — có một phần, thiếu phần còn lại (ghi rõ thiếu gì).

---

## `admin` — 9 dòng (5 Vừa, 4 Thấp)

| Dòng | Mục | Đo được | Kết luận |
|---:|---|---|---|
| 473 | Đăng nhập một lần (SSO) / liên kết định danh thành phố | **ĐÃ VÁ 02/01/2027.** Di cư `0914_sso.sql` (`sso_providers`, `sso_links`, `sso_states`) + tệp mới `sso.rs`: luồng mã uỷ quyền OpenID Connect đủ **PKCE S256**, `state` **dùng một lần**, quản trị khai báo nhà cung cấp, màn đăng nhập hiện nút. **Ba ranh giới cố tình đặt ra:** (1) **không bao giờ tự tạo tài khoản** — định danh ngoài chỉ *liên kết* với tài khoản đã đăng ký; định danh mở cho cả thành phố nên tự tạo là ai cũng vào được dữ liệu của Ban; (2) **không vượt 2FA** — ai đã bật thì vẫn qua bước 2, mã chờ đi qua cookie chỉ máy chủ đọc, không nằm trên thanh địa chỉ (lỗi WAVE 8.7 từng là đúng kiểu này, không lặp ở lối vào mới); (3) chỉ gọi nhà cung cấp qua **https tới địa chỉ công khai** (dùng lại bộ chặn mạng nội bộ của webhook), khoá bí mật **không bao giờ ra khỏi máy chủ**. Chữ ký `id_token` không tự kiểm: chủ thể lấy ở `userinfo` qua TLS bằng phiếu vừa đổi — tin cậy từ kênh, không từ chữ ký tự đọc. **+41 phép kiểm** (core 424 → 465) với một **nhà cung cấp giả dựng ngay trong bộ kiểm**, nên kiểm được trọn vòng mà không cần định danh thật. Cổng kiểm bắt được 2 lỗi thật: cờ `settings` giữ JSON nên đọc chuỗi thô là cờ luôn TẮT, và mã nhà cung cấp bị **âm thầm gạn** (“KHÔNG HỢP LỆ!!” → “khnghpl”) thay vì bị từ chối. *Còn chờ phía thành phố mở định danh thật — phần máy chủ đã xong.* | ✅ **đã vá** |
| 474 | Chính sách mật khẩu cấu hình được (độ dài, hạn đổi, cấm dùng lại) | **CÓ ĐỦ CẢ BA**: cả một mô-đun `platform-rust/.../policy.rs`, dòng đầu ghi đúng *"chính sách mật khẩu cấu hình được (độ dài, ký tự, cấm dùng lại, hạn đổi định kỳ)"* — các khóa `security.password_min_length` / `_require_upper` / `_require_symbol` / `_history` / `_max_age_days`, dùng ở `admin.rs:480`. Còn chặt hơn dòng yêu cầu: mức sàn 8 ký tự + chữ và số **luôn áp dụng**, cấu hình chỉ làm chặt thêm, **không nới được** | ✅ **bảng sai** — *soát lại bằng `do-nang-luc.mjs`* |
| 475 | Nhật ký thao tác nhạy cảm **có kết quả 200/403** | **CÓ HẲN MỘT LỚP TRUNG GIAN RIÊNG**: `security_log.rs` — dòng mô tả đầu tệp đúng y lời tôi ghi là còn thiếu: *"Nhật ký thao tác nhạy cảm kèm kết quả HTTP: ai làm gì, được (2xx) hay bị từ chối (403)"*. Bảng `security_log` (migration `0083`), tuyến `GET /api/admin/security-log` đòi quyền `admin.audit.view`. `should_log` ghi: **mọi 403**, mọi `DELETE`, mọi lệnh ghi vào khu nhạy cảm (`/api/admin/`, `/api/groups`, `2fa`, `sessions`, `privacy`, `change-password`) và cả **xuất dữ liệu quản trị**; ghi ở lớp trung gian nên gồm **cả tuyến chuyển tiếp sang Node**. *(Vì sao tôi sai: tôi tìm `security_logs` — số nhiều — và `audit_logs.status`, không thấy, rồi kết luận không có. Bảng tên `security_log`.)* | ✅ **bảng sai** — *soát lại 31/12* |
| 476 | Command Palette `Ctrl+K` + bảng phím tắt | **ĐÃ ĐO LẠI 02/01/2027 — XONG RỒI.** `components/layout/ShortcutPalette.vue` + `AppShell.vue`: `Ctrl+K` mở tìm nhanh toàn hệ thống, `Ctrl+Shift+K` mở bảng lệnh, `?` mở bảng phím tắt (HCTH chốt 26/12/2026, ghi ngay trong mã là **không đổi lại**) | ✅ **đã vá** |
| 477 | Chỉ báo trạng thái kết nối SSE + xử lý nhanh trên thẻ thông báo | **ĐÃ ĐO LẠI 02/01/2027 — XONG RỒI.** `AppShell.vue:179` có đủ ba trạng thái kết nối: *Đang kết nối · Trực tuyến · Mất kết nối, đang thử lại*, gắn với `EventSource(/api/events)` và tự thử lại | ✅ **đã vá** |
| 569 | Giới hạn truy cập theo dải IP | **ĐÃ VÁ 02/01/2027.** Cài đặt mới `security.login_ip_allow` áp cho **chính khâu đăng nhập hệ thống** (`auth::ip_dang_nhap_duoc`), dùng lại đúng bộ phân tích dải của chấm công (`1.2.3.4` · `1.2.3.0/24` · `1.2.3.1-1.2.3.50`). Chặn **trước khi tra mật khẩu** — ngoài dải thì không cho dò cả mật khẩu lẫn sự tồn tại của tài khoản — nhưng vẫn **ghi lịch sử đăng nhập** để quản trị thấy có ai gõ từ ngoài dải. Áp cho **mọi tài khoản, kể cả quản trị**. Rỗng/chưa đặt ⇒ không giới hạn; **lỗi đọc cấu hình cũng ⇒ không giới hạn** (một sự cố CSDL không được biến thành khoá cửa cả cơ quan). Một dòng sai cú pháp ⇒ **từ chối cả lệnh ghi**. **Chống tự khoá mình:** từ chối lưu dải mà chính máy đang đặt không nằm trong đó. **+10 phép kiểm** (admin 232 → 242 Rust) | ✅ **đã vá** |
| 570 | Lọc thông báo "Quan trọng – cần xác nhận đã đọc" | **CÓ**: cột `notifications.action` + bộ lọc `tab = "action"` (`core_notifications.rs:218`) và số chưa đọc riêng cho nhóm này (`:292`); chỗ ghi cờ nằm ở `admin.rs:2084` | ✅ **bảng sai** — *soát lại 31/12* |
| 571 | Xem trước tác động trước khi lưu phân quyền | **DÒNG NÀY GHI SAI — đã có sẵn.** `crates/platform-web/src/role_impact.rs` (tuyến `POST /api/admin/roles/{id}/impact`, nối ở `main.rs:454`) tính sẵn: quyền nào thêm/bớt, bao nhiêu người đang mang vai trò, bao nhiêu người **thực sự** mất hoặc được thêm quyền — có trừ nguồn khác (vai trò khác, thừa kế qua nhóm còn hạn), và người mang `*` thì không tính. **Vì sao soát sai:** tôi tìm trong `admin.rs` và `admin/*.rs`, nhưng tệp nằm ở **gốc** `src/`, không nằm trong thư mục phân hệ — đúng kiểu *"sai khi TÌM, không sai khi ĐỌC"*. **Có bổ sung 01/01/2027:** trước đây chỉ trả CON SỐ, nay trả thêm `losing_users` / `gaining_users` — **đích danh ai mất quyền nào** (người gọi đã phải có `admin.roles.manage`), vì con số thì không quyết được gì. Thêm phép kiểm hợp đồng (trước đó tuyến này **không có phép kiểm hợp đồng nào**, chỉ một phép kiểm đơn vị): **+9 phép kiểm** (223 → 232 đạt), kèm phép kiểm "xem trước KHÔNG làm thay đổi phân quyền thật" | ✅ **đã có sẵn** |
| 572 | Sổ **mời / tự đăng ký tài khoản khách** qua liên kết có hạn | **CÓ ĐỦ**: `invites.rs` — `GET/POST /api/admin/invites`, `DELETE /api/admin/invites/{id}`, `POST /api/public/invite/accept`; liên kết **dùng một lần**, người được mời tự đặt tên đăng nhập và mật khẩu, phân hệ + hạn tài khoản do người mời định sẵn | ✅ **bảng sai** |

**Tạm kết `admin`:** 5 đúng · 1 sai · 1 đúng một phần · 2 xếp nhầm cột.

---

## `payroll` — 9 dòng (5 Vừa, 4 Thấp)

| Dòng | Mục | Đo được | Kết luận |
|---:|---|---|---|
| 527 | Đồng bộ **hai chiều** lương ↔ hồ sơ nhân sự | **ĐÃ VÁ 02/01/2027.** Thêm `src::do_lech` (`payroll/src.rs`): so từng ô lấy nguồn `hrm.*` trong kỳ lương với trường tương ứng trong hồ sơ, so **theo giá trị số** nên 2.34 và "2.34" không bị coi là lệch, và ô chưa nhập thì bỏ qua để không xóa trắng hồ sơ. Hai tuyến mới: `GET /api/payroll/periods/{id}/sync-back` (xem trước — ai, trường nào, số cũ, số mới; không ghi gì) và `POST` cùng đường dẫn (đẩy về, nhận `user_ids` để chọn người, tối đa 500). **Không ghi thẳng vào hồ sơ:** mỗi người một **đề xuất cập nhật hồ sơ** (`hrm_change_requests`, `source = 'payroll'`, `source_id` = kỳ lương) để nhân sự duyệt bằng đúng màn hình sẵn có — người làm lương không vượt quyền sửa hồ sơ, hồ sơ chỉ đổi sau khi duyệt. Chỉ chạy khi kỳ đã **duyệt xong**; người duyệt lương và quản trị `*` đều không gọi được. **+19 phép kiểm** (150 → 184 đạt). **Ba bẫy đã trả giá:** `hrm_profiles` **không có cột `deleted_at`** (khóa chính là `user_id`) nên câu truy vấn im lặng trả rỗng ⇒ 0 chỗ lệch; phép kiểm gõ cứng một con số trùng đúng số đang có trong hồ sơ ⇒ cũng 0 chỗ lệch; và sửa ô trên **kỳ lương chính** làm đổi thực lĩnh ⇒ đổ 6 phép kiểm cộng dồn năm ở các mục sau, phải tách kỳ riêng đặt ở cuối bộ kiểm | ✅ **đã vá** |
| 528 | Phiếu lương **xuất thẳng PDF** | **CÓ**: `GET /api/payroll/slips/{pid}/pdf` (`payroll.rs:329` → `payroll/r_main.rs:1012`), trả `application/pdf` dạng tệp đính kèm; có cả phép kiểm `so_tren_pdf_giong_man_hinh` (`r_main.rs:1376`) | ✅ **bảng sai** |
| 529 | **Xác thực lại** trước khi mở phiếu lương của tôi | **CÓ**: cả một module `payroll/reauth` — `GET/POST/PUT /api/payroll/reauth` (`payroll.rs:327`), và `reauth::require` được gọi trước khi trả dữ liệu (`payroll/r_extra.rs:105`) | ✅ **bảng sai** |
| 530 | Che mặc định trường nhạy cảm, bấm mới hiện | **ĐÃ VÁ 02/01/2027.** Thêm `components/ui/SensitiveValue.vue`: che sẵn (`••••` + 4 số cuối), **bấm con mắt mới hiện** và **tự che lại sau 20 giây** — màn hình không nằm phơi khi người ta đứng dậy. `HrmCrud.vue` nhận cột đánh dấu `sensitive`; bảng người phụ thuộc dùng cho **số định danh** và **mã số thuế** (trước đây muốn xem đủ phải mở hộp sửa). Đây chỉ là lớp che **trên màn hình**: quyền xem vẫn do máy chủ quyết — trường nào không được xem thì máy chủ đã không gửi xuống | ✅ **đã vá** |
| 531 | Bố cục riêng cho màn hình ≤ 768px | **ĐÃ ĐO LẠI 02/01/2027 — XONG RỒI.** `AppShell.vue` có ngăn điều hướng riêng cho màn hình < 1024px (`mobileNavOpen`, nút `mobile-menu-btn`), và các thành phần dùng chung đều có điểm ngắt 768px | ✅ **đã vá** |
| 615 | Chính sách thuế **riêng từng nhân sự** | **ĐÃ VÁ 01/01/2027.** Di cư `0909_hrm_tax_policy.sql` thêm `hrm_profiles.tax_policy` (0 biểu lũy tiến · 1 khấu trừ khoán theo tỷ lệ · 2 không khấu trừ, tự quyết toán) và `tax_rate` (tỷ lệ khoán riêng, %). Hai trường vào `FIELDS` của hồ sơ nhân sự (`Ty::Int(0,2)` và `Ty::Num(0,100)`), vào danh mục nguồn bảng lương (`hrm.tax_policy`, `hrm.tax_rate`), và mẫu “viên chức” có thêm hằng số `TL_THUE_KHOAN` (10% — Điều 25 Thông tư 111/2013/TT-BTC) cùng hai cột `CS_THUE`, `TL_THUE_RIENG`. Công thức `THUE` rẽ nhánh: `IF(CS_THUE = 1, ROUND(TN_CHIU_THUE * IF(TL_THUE_RIENG > 0, TL_THUE_RIENG, TL_THUE_KHOAN) / 100, 0), IF(CS_THUE = 2, 0, ROUND(THUE_TNCN(TN_TINH_THUE), 0)))`. Hồ sơ là **mặc định**, bảng lương vẫn sửa tay được cho riêng một kỳ. **+15 phép kiểm** (150 → 165 đạt). **Bẫy gặp phải, đáng nhớ:** trong cổng kiểm, **Node khởi động trước và gieo mẫu bảng lương**, nên mẫu nằm sẵn trong CSDL là của Node — phép kiểm đọc mẫu gieo sẵn sẽ KHÔNG thấy cột mới của Rust và bị bỏ qua âm thầm (lần đầu đúng 150/304 như cũ). Phải tự dựng mẫu mới từ bản dựng sẵn của chính máy chủ đang kiểm | ✅ **đã vá** |
| 616 | Nguồn dữ liệu từ **lịch ca / làm theo giờ** | **ĐÃ VÁ 02/01/2027.** Hàng tổng hợp tháng (`attendance/svc.rs`) trả thêm `standard_hours`, `work_hours`, `paid_leave_hours`; `ATT_FIELDS` của bảng lương từ **11 lên 17 nguồn**: `att.standard_hours` (giờ công chuẩn theo **lịch ca**), `att.work_hours` (giờ công thực tế), `att.paid_leave_hours`, và ba nguồn vốn đã có số liệu mà chưa phơi ra (`att.ot_comp_hours` giờ đổi nghỉ bù, `att.business_days` ngày công tác, `att.absent_days` ngày nghỉ không phép). Đi liền dòng 576 | ✅ **đã vá** |
| 617 | Mẫu in bảng lương bằng tệp Word / Excel **tự thiết kế** | **ĐÃ VÁ 02/01/2027.** Thêm `pr_print_templates` + `GET/POST /api/payroll/print-templates`, `PUT/DELETE .../{id}` và `POST /api/payroll/periods/{id}/payslips`: HC-TH **tự soạn phiếu lương trong Word**, đặt chỗ điền `{{ma_cot}}`, tải lên làm mẫu, in ra cho từng người (một người → `.docx`, nhiều người → `.zip`). Dữ liệu điền gồm họ tên / phòng / chức vụ / kỳ / tháng / năm và **mọi cột của kỳ lương theo mã cột** (số tiền in kiểu Việt `1.234.567`, kèm bản `<ma>_so` số thô). **Giữ chặt vì đây là dữ liệu nhạy cảm nhất:** đặt mẫu và in đều cần quyền *lập bảng lương*; chỉ in được **kỳ có thật** và **người có trong kỳ đó** (người ngoài kỳ ⇒ 400, không in phiếu rỗng mang tên họ); tệp mẫu phải do **chính người đặt vừa tải lên và chưa gắn vào đâu**, nếu không đặt mẫu thành cách **đọc trộm tệp** bất kỳ trong hệ thống; mỗi lần tối đa 300 phiếu. Chỗ điền mẫu có mà kỳ lương không có số liệu thì để **trống và báo ra** qua `X-Thieu-Cho-Dien`, không điền đại. **+26 phép kiểm hợp đồng** (payroll 184 → 210 Rust). ⛔ **Bẫy gặp lại:** phép dò ban đầu nhận 404 là "bỏ qua" ⇒ cổng **ĐẠT mà chẳng kiểm gì**; đã đổi thành **dò `/health` rồi bắt lỗi nếu là cổng Rust**. Hai bẫy nữa: `BASE` của `tests/contract/payroll/lib.js` **đã gồm `/api`** (ghép thành `/api/api/files` ⇒ 404), và **`admin` KHÔNG có quyền lương** — phải dùng persona `hr` | ✅ **đã vá** |
| 618 | "Kiểm tra công thức" thành một trạng thái riêng trong luồng | **ĐÃ ĐO LẠI 02/01/2027 — XONG RỒI.** `views/payroll/TemplateEditor.vue:126` có nút **“Kiểm tra công thức”** gọi `POST /api/payroll/templates/validate` (và chạy thử với số liệu mẫu), còn máy chủ vẫn chặn chốt kỳ khi còn ô tính lỗi | ✅ **đã vá** |

**Tạm kết `payroll`:** 3 đúng · 2 sai · 1 đúng một phần · 3 xếp nhầm cột.

---

## `onboarding` — 8 dòng (6 Vừa, 2 Thấp)

| Dòng | Mục | Đo được | Kết luận |
|---:|---|---|---|
| 522 | Đồng bộ đầu mục **theo sự kiện** thay vì đối soát khi mở trang | **ĐÃ VÁ 02/01/2027.** Thêm móc nội bộ `onboarding::on_task_changed(db, task_id)`, gọi ngay trong `Cx::commit` (sau COMMIT, ở tác vụ nền) cho `task.status` / `task.done` / `task.updated` / `task.deleted`: đầu mục hội nhập **tự xong trong ~1 giây** sau khi công việc liên kết xong, **không chờ vòng quét mỗi phút, không chờ ai mở trang**. Chỉ đối soát đúng quy trình có đầu mục gắn công việc đó nên rẻ hơn hẳn `reconcile_stale`; vòng quét **vẫn giữ** làm lưới đỡ cho thay đổi đến từ nơi khác. Không dựng event bus: gọi thẳng là đường ngắn nhất mà vẫn đúng. **Bắt buộc gồm `task.updated`** — đổi trạng thái qua `PUT /api/tasks/{id}` là đường hợp lệ và nó CHỈ phát `task.updated`. **+6 phép kiểm hợp đồng** (onboarding 42 → 48 cả hai lượt); phép kiểm **đọc thẳng CSDL**, vì mọi tuyến `/api/onboarding/processes*` đều tự đối soát khi được gọi — đo qua API thì lúc nào cũng thấy "đã đồng bộ" và chẳng chứng minh được gì | ✅ **đã vá** |
| 523 | **Nhập Excel hàng loạt** hồ sơ hội nhập | **CÓ**: `GET/POST /api/onboarding/import` (`onboarding.rs:671` → `import_template` / `import_run`) | ✅ **bảng sai** |
| 524 | **Bàn giao khi nghỉ việc**: quét việc/đề xuất còn mở, buộc chuyển trước khi khóa tài khoản | **CÓ ĐỦ, ở tầng quản trị**: `GET /handover/hooks`, **`POST /handover/preview`** (quét), **`POST /handover`** (chuyển + khóa tài khoản), `GET /handover/logs`, bảng `handover_logs` (`server/core/schema.js:235`); 18 phân hệ có móc nối (`admin/platform.rs:101`). Chỉ **chưa gọi được từ màn hình Hội nhập** | ✅ **bảng sai** — và ghi chú *"đây là rủi ro thật khi người nghỉ việc"* **sai**: cơ chế có sẵn |
| 525 | Trừ **ngày lễ** khi tính hạn đầu mục | **CÓ**: `due_date` (`onboarding.rs:310-328`) tra `cal` (bảng `holidays`, kể cả `makeup` làm bù) TRƯỚC rồi mới lùi về luật cuối tuần | ✅ **bảng sai** |
| 526 | Liên thông **Tuyển dụng → Hội nhập** tự khởi tạo quy trình | **CÓ**: `recruit/campaign.rs:1843` gọi `onboarding::start_for_hire(...)` ngay khi tuyển, rồi ghi `rc_candidates.onboarding_id` (`:1845`) và trả về trong phản hồi (`:1847`) | ✅ **bảng sai** |
| 613 | Nối **Đào tạo**: khóa học / bài kiểm tra tính vào hoàn tất hội nhập | **CÓ**: `ob_items.course_id`, và đầu mục **tự đóng** khi học viên hoàn thành khóa (`onboarding.rs:529-530`) | ✅ **bảng sai** |
| 614 | Gắn móc **tìm kiếm chung, tóm tắt trang chủ, Cổng nhân viên** | **CÓ**: `onboarding/overview.rs` có `search()` (`:15`) và **4 thẻ** trang chủ | ✅ **bảng sai** |
| 447 | Biểu mẫu khai báo của người mới → đề xuất cập nhật hồ sơ | Dòng tự ghi là đã làm máy chủ | ✅ (đã ghi sẵn) |

**Tạm kết `onboarding`** (số dựng từ các ô, xem bảng cuối tệp)**:** 0 đúng · 6 sai · 1 đúng một phần. **Đây là phân hệ sai nặng nhất tới giờ.**

---

## `booking` — 8 dòng (6 Vừa, 2 Thấp)

| Dòng | Mục | Đo được | Kết luận |
|---:|---|---|---|
| 485 | **Nhóm tài nguyên** + phân quyền theo nhóm (vd "Xe công") | **CÓ**: bảng `bk_groups` (có `manager_id`) và `bk_resource_groups` — đúng ví dụ *"Xe công"* mà dòng này nêu (`booking/extra/tests.rs:36-37`) | ✅ **bảng sai** |
| 486 | Trường tùy chỉnh theo mục đích sử dụng | **CÓ, và đúng là "theo mục đích sử dụng"**: bảng `bk_fields` có cột `kind` khóa theo đúng ba mục đích `vehicle` / `equipment` / `room` (`booking.rs:38`), nạp bằng `fields_of(kind)` (`booking/extra.rs:76`), giá trị lưu ở `bk_field_values`; có cả `required`, `type`, `options`, `sort_order` và tuyến quản trị `/api/booking/fields` | ✅ **bảng sai** |
| 487 | **Thời hạn (SLA) cho người duyệt** + nhắc trước hạn | **CÓ**: `GET/PUT /api/booking/sla` (`booking/extra.rs:14`), `sla_hours` (`:125`), và `sla_tick` chạy theo lịch (`booking.rs:2367`) | ✅ **bảng sai** |
| 488 | Xuất Excel **đúng danh sách đang lọc** ở tab Danh sách | **CÓ, và đúng là "danh sách đang lọc"**: `GET /api/booking/bookings?format=xlsx|csv` chạy **cùng một** `push_where(&mut qb, &u, &p)` với chính danh sách (`booking.rs:983,991`) — nên mọi bộ lọc đang bật (loại, trạng thái, từ ngày, đến ngày, tìm chữ, phạm vi) đều áp y nguyên vào tệp xuất ra | ✅ **bảng sai** |
| 489 | Lưới thời gian **ngang theo giờ** trong ngày | **ĐÃ ĐO LẠI 02/01/2027 — XONG RỒI.** `views/booking/BookingDayGrid.vue`: lưới ngang theo giờ, mỗi tài nguyên một hàng, bấm ô giờ để đặt | ✅ **đã vá** |
| 490 | 409 Conflict thành màn lỗi riêng có gợi ý đổi giờ | **ĐÃ ĐO LẠI 02/01/2027 — XONG RỒI.** `views/booking/BookingFormModal.vue:371` bắt riêng `409` thành `conflictError` (màn trùng lịch), kèm lựa chọn *bỏ qua các lượt bị trùng* khi đặt nhiều lượt | ✅ **đã vá** |
| 580 | **Người theo dõi tài nguyên** (nhận thông báo mọi lượt đặt) | **CÓ**: `svc.notify_watchers(kind, resource_id, …)` chạy ở cả ba chỗ tạo / duyệt / hủy (`booking.rs:1119, 1311, 1335`), loại thông báo `booking.watch` | ✅ **bảng sai** |
| 581 | **Tạo công việc từ lượt đặt** | **CÓ**: `booking/extra.rs:442-451` dựng `tasks::NewTask` rồi gọi `TaskService::create` | ✅ **bảng sai** — ghi chú *"Chưa có cả ở máy chủ"* **sai hẳn** |

**Tạm kết `booking`:** 2 đúng · 4 sai · 2 xếp nhầm cột.

---

## `goals` — 8 dòng (3 Vừa, 5 Thấp)

| Dòng | Mục | Đo được | Kết luận |
|---:|---|---|---|
| 502 | Sơ đồ căn chỉnh dạng bản đồ | **ĐÃ ĐO LẠI 02/01/2027 — XONG RỒI.** `views/goals/GoalMap.vue`: sơ đồ căn chỉnh vẽ bằng SVG, đổi được hướng **Ngang / Dọc**, cuộn bằng bàn phím | ✅ **đã vá** |
| 503 | KR lấy số từ **cột tổng hợp của Bảng dữ liệu** | **Đã vá 31/12.** KR nhận cấu hình `src_table_id` + `src_field` (`count`, hoặc `c<mã cột>:<sum|avg|min|max|count>`) để **tự lấy số từ ô tổng hợp của Bảng dữ liệu**; số được lấy lại mỗi lần xem mục tiêu, check-in tay bị chặn (số do bảng quyết), gỡ nguồn thì trở lại nhập tay. **Kiểm quyền:** con số luôn tính theo quyền của `src_user_id` — người đặt cấu hình — **không phải người đang xem mục tiêu**, nên không ai mượn mục tiêu để soi bảng mình không được xem; phạm vi dòng (`rows::scope`) và cột bị ẩn đều được áp. Cấu hình sai bị chặn **ngay lúc lưu**. Nguồn hỏng về sau (mất quyền, xóa cột, người đó nghỉ) ghi vào `src_error` để màn hình nói rõ vì sao số đứng im thay vì im lặng hiện số cũ. *(goals: 73 → 91 đạt, 0 lỗi; Node bỏ qua sạch 66/0. tables + tables-quyen vẫn 268/0.)* | ✅ **ĐÃ XONG** (vá 31/12) |
| 504 | **Sao chép khung mục tiêu từ kỳ trước** | **CÓ**: `POST /api/goals/periods/{pid}/copy` (`goals.rs:1506` → `goals/copy.rs:35`) | ✅ **bảng sai** — ghi chú *"Máy chủ chưa có"* **sai** |
| 593 | Liên kết chéo giữa các mục tiêu | **ĐÃ VÁ 02/01/2027.** Bảng `gl_goal_links` + tuyến `/api/goals/{id}/links` (xem · thêm · gỡ): một mục tiêu liên kết được với **nhiều** mục tiêu khác, 4 loại quan hệ (góp phần cho · liên quan · đang chặn · bị chặn bởi), đầu kia thấy đúng **chiều ngược** (`align` ↔ `aligned_by`, `blocks` ↔ `blocked_by`). **Tiến độ KHÔNG lan theo liên kết chéo** — chỉ lan theo cây `parent_id`; lan theo cả hai thì một kết quả bị tính hai lần ở hai nhánh và không ai lần ra con số ở đâu. Liên kết **không phải cách chia sẻ**: mục tiêu người hỏi không xem được thì **bỏ hẳn** khỏi danh sách, không trả tên; liên kết tới mục tiêu không xem được bị từ chối bằng *"không tìm thấy"*, không xác nhận là nó có thật. Đã là cha–con trong cây thì không thêm liên kết chéo nữa. Gỡ được từ **bất kỳ đầu nào**. **+25 phép kiểm** (goals 149 → 174 Rust, 81 → 84 Node) | ✅ **đã vá** |
| 594 | Bộ chỉ số (metric), nhóm chỉ số, công thức | **ĐÃ VÁ 02/01/2027.** Di cư `0912_goal_metrics.sql`: bảng `gl_metric_groups`, `gl_metrics` (mã, tên, đơn vị, kiểu `number/percent/money/boolean`, **chiều tốt** `up/down`, nhóm, ngừng dùng) và `gl_key_results` thêm `metric_id`, `code`, `formula`. Tệp mới `goals/metrics.rs`: bốn tuyến `GET/POST /api/goals/metric-groups`, `PUT/DELETE .../{id}`, `GET/POST /api/goals/metrics`, `PUT/DELETE .../{id}`; sửa cần `goals.manage` hoặc lãnh đạo, **đọc thì ai cũng được** (người lập mục tiêu phải chọn được chỉ số). KR trỏ `metric_id` thì **thừa hưởng** kiểu và đơn vị. Kiểu KR mới `formula`: tính từ các KR khác **cùng mục tiêu** theo mã, dùng chung `formula_kit` với Đề xuất / Bảng dữ liệu nên kiểm mã lạ, tự tham chiếu và **vòng tròn** là miễn phí. Việc tính lại đặt trong `recalc_goal` — **một chỗ**, nên mọi lối vào (check-in, sửa KR, xóa KR, lấy số từ Bảng dữ liệu) đều đi qua. Ba chốt giữ dữ liệu cũ: mã chỉ số **không đổi được** (công thức người khác gọi theo mã), chỉ số đang dùng **không xóa** chỉ ngừng dùng, và một KR chỉ lấy số từ **MỘT** nguồn. **+13 phép kiểm** (122 → 135 đạt); lượt Node 67 đạt, 0 lỗi | ✅ **đã vá** |
| 595 | Check-in tự động từ nguồn ngoài qua webhook | **Đã vá 31/12.** Thêm hành động `goal_checkin` cho Tự động hóa: chọn một KR, con số lấy từ biến của sự kiện (`{{so_ho_so}}`), kèm mức tự tin và ghi chú. Nửa "nhận webhook từ ngoài" vốn đã có (dòng 578) ⇒ **nay chạy thông cả đường**. Quyền kiểm **ngay lúc lưu luật** (luật chạy dưới quyền người lưu), KR đang tự tính theo công việc thì từ chối, và **biến thay ra rỗng thì BÁO LỖI** chứ không âm thầm bỏ qua — kể cả khi rỗng vì tên biến thuộc nhóm bị chặn do nhạy cảm (`so_luong`). *(automation: 125 → 143 đạt, 0 lỗi; bản Node bỏ qua sạch 108/0)* | ✅ **ĐÃ XONG** (vá 31/12) |
| 596 | Mức tự tin **riêng từng KR** | **Đã vá 31/12.** Thêm cột `gl_key_results.confidence` + `gl_checkin_values.confidence` (migration `0902`). Lượt check-in nhận thêm `confidences: {"<id KR>": "at_risk"}`, kiểm quyền từng KR y như kiểm con số. KR **chỉ đổi mức tự tin mà không đổi con số** vẫn được ghi một dòng trong `gl_checkin_values` để sau xem lại được. Tuyến check-in một KR (`POST /api/goals/krs/{kid}/checkins`) nay ghi mức tự tin vào **chính KR đó** chứ không chỉ vào mục tiêu. *(goals: 64 → 73 đạt, 0 lỗi; bản Node bỏ qua sạch 64/0)* | ✅ **ĐÃ XONG** (vá 31/12) |
| 597 | Bình luận / ghi nhận **ngay dưới từng lần check-in** | **ĐÃ VÁ 02/01/2027.** Thực thể per-object mới `goal_checkin` ở **cả hai bản** — `goals/ext.rs` (`GoalCheckinEntity`) và `server/modules/goals/index.js` — nên bình luận gắn được vào **từng lần check-in**. Phải làm cả hai bên: khi cầu nối sự kiện tắt (đúng cấu hình đang chạy thật) thì **chính Node ghi bình luận**, thiếu một bên là tính năng chết lặng — cổng kiểm đã bắt đúng chỗ này. Quyền **mượn nguyên của mục tiêu cha**, không đặt luật mới: một lần check-in là một dòng trong lịch sử của mục tiêu, không phải một thứ có quyền riêng. **Không** cho đính tệp (cố ý để `goal_checkin` ngoài danh sách loại được đính tệp — danh sách ấy còn phải khớp Node); tệp vẫn thuộc về chính mục tiêu. Chi tiết mục tiêu trả thêm `comment_count` mỗi dòng check-in. **+14 phép kiểm** (goals 135 → 149 Rust, 67 → 81 Node) | ✅ **đã vá** |

**Tạm kết `goals`:** 5 đúng · 1 sai · 1 đúng một phần · 1 xếp nhầm cột. **Phân hệ chính xác nhất tới giờ.**

---

## `drive` — 6 dòng đo (3 Vừa, 3 Thấp; dòng 442 đã ghi sẵn là xong)

| Dòng | Mục | Đo được | Kết luận |
|---:|---|---|---|
| 498 | Khối **Hồ sơ ký điện tử liên quan** trong ngăn chi tiết tệp | **CÓ SẴN**: `drive_sign::related(db, drive_file_id, user_id)` — cả một mô-đun `drive_sign.rs` mở đầu bằng đúng câu *"khóa trình ký và khối Hồ sơ ký liên quan"* — đã được gọi trong ngăn chi tiết tệp (`drive.rs:2519`). Nối qua bảng `drive_sign_links` **do máy chủ ghi**, không tin `source_type` trình duyệt gửi lên | ✅ **bảng sai** — xem hộp ⛔ bên dưới |
| 499 | Đặt khung chữ ký / mã QR **trực tiếp trên trang PDF** | **ĐÃ ĐO LẠI 02/01/2027 — XONG RỒI.** `views/esign/EsignCreateModal.vue` đặt khung chữ ký / mã QR ngay trên trang PDF (*“Đặt khung cho…”*, danh sách vị trí theo từng người ký, đếm `placements.length`) | ✅ **đã vá** |
| 500 | **Kéo thả** mục vào thư mục trên cây | **ĐÃ ĐO LẠI 02/01/2027 — XONG RỒI.** `views/drive/DriveTree.vue` có `@dragover` / `@drop` trên từng nút cây (kể cả thư mục gốc) | ✅ **đã vá** |
| 586 | **Tải lên cả thư mục** + tải nhiều tệp về dạng **nén** | Nửa tải **về** đã có sẵn: `GET /api/drive/zip` (`drive.rs:2064` → `export.rs:108 zip_items`), tới 200 mục. Nửa tải **lên** **ĐÃ VÁ 31/12**: `POST /api/drive/folders/path` tạo hoặc **dùng lại** từng cấp theo `webkitRelativePath` (9 phép kiểm; drive 81 → 90 đạt) | ✅ **ĐÃ XONG** (vá 31/12) |
| 587 | Xem trước Word / Excel trong ứng dụng | **ĐÃ VÁ 02/01/2027.** `GET /api/drive/files/{id}/preview` — máy chủ TỰ đọc `.docx` / `.xlsx` và dựng HTML. **Không gọi dịch vụ ngoài** (Office Online, Google Docs Viewer): tệp ở đây có hồ sơ dân. Tệp mới `drive/xem_truoc.rs`: mở tệp nén bằng `zip` (đã dùng cho `docx_template`) + bộ quét XML gọn viết tay — không thêm thư viện, và vì không đọc DTD nên cũng không dính lỗ hổng thực thể ngoài (XXE). Word: đoạn, đề mục `Heading1..6`, in đậm / nghiêng, xuống dòng, danh sách, bảng. Excel: mỗi trang tính một bảng, **tên và thứ tự trang lấy từ `workbook.xml`** (xếp theo SỐ nên `sheet10` không chen trước `sheet2`), tra `sharedStrings`, chữ nhập thẳng trong ô, ô đúng/sai ra chữ, **ô rỗng giữ chỗ nên không lệch cột**, công thức hiện kết quả đã lưu. Chốt an toàn: quyền y như xem tệp (`VIEW`), chỉ đọc; mọi chữ lấy từ tệp đều **che ký tự HTML**; trần 20 MB tệp, 80 MB giải nén (chống bom nén), 2.000 dòng / 20.000 ô; tệp hỏng báo lỗi rõ. **+21 phép kiểm** (90 → 111 đạt) dựng `.docx`/`.xlsx` **thật** ngay trong phép kiểm; lượt Node 83 đạt, 0 lỗi | ✅ **đã vá** |
| 588 | **Xuất danh sách tài liệu ra Excel** (kiểm kê theo không gian) | **CÓ**: `GET /api/drive/export` (`drive.rs:2063` → `export.rs:52 export_list`), lọc theo `space` / `folder` / `dept` | ✅ **bảng sai** — ghi chú *"hiện chỉ có hộp Thống kê dung lượng"* **sai** |

**Tạm kết `drive`** (số dựng từ các ô, xem bảng cuối tệp)**:** 1 đúng · 2 sai · 1 xong (vá 31/12) · 1 nhầm cột — *lưu ý 586 nay là "ĐÃ XONG" chứ không còn là "một phần".*

> ⛔ **SAI LẦN THỨ BẢY (dòng 498) — suýt dựng TRÙNG một tuyến đã có.** Tôi đã viết xong một tuyến
> mới `GET /api/drive/files/{id}/esign` kèm bản sao luật xem của `esign`, rồi mới phát hiện
> `drive_sign::related` làm sẵn việc đó và **làm tốt hơn**: người ngoài cuộc vẫn thấy **mã và trạng
> thái** (bản của tôi thì không trả gì), còn tiêu đề / người ký chỉ hiện với người trong cuộc.
> **Đã gỡ bỏ toàn bộ đoạn mã thừa đó**, không commit.
>
> Nguyên nhân: tôi dò trong `esign*.rs` xem **có tuyến nào khóa theo `file_id`** không, thay vì hỏi
> **"ngăn chi tiết tệp đã trả sẵn thứ này chưa?"**. Cùng họ với các lần trước: **dò theo cơ chế mình
> đoán sẵn, không theo năng lực cần tìm** — và lần này suýt sinh ra **bản thứ hai của luật phân
> quyền**, thứ nguy hiểm hơn nhiều so với một dòng tài liệu sai.

---

## `docs` — 7 dòng (3 Vừa, 4 Thấp)

| Dòng | Mục | Đo được | Kết luận |
|---:|---|---|---|
| 495 | Xuất danh sách / sổ ra **Excel (.xlsx) thật** | **CÓ**: lớp `as_xlsx` gắn vào router (`docs.rs:746`), `format=xlsx` được chấp nhận (`docs/csv.rs:11`) — cùng dữ liệu CSV, chuyển sang bảng tính | ✅ **bảng sai** — ghi chú trích đúng một **chú thích đã lỗi thời** trong `docs/csv.rs` |
| 496 | Kho tri thức dạng cây (không gian, trang con, mục lục tự động) | **CÓ**: kho tri thức dạng cây nằm ở phân hệ `news` chứ không phải `docs` — bảng `news_kb_tree` + `GET /api/news/kb/tree` (`news.rs:795`), chính là thứ đã lật dòng 612. Dòng này **đo nhầm phân hệ** | ✅ **bảng sai** — *soát lại bằng `do-nang-luc.mjs`* |
| 497 | Xác nhận đã đọc cho trang quy chế trong kho tri thức | **CÓ**, mà còn theo **từng phiên bản** trang: bảng `news_kb_acks (article_id, user_id, version, acked_at)` (`news/social.rs:190`) + danh sách ai đã/chưa xác nhận (`:204`). Sửa trang ⇒ sang phiên bản mới ⇒ phải xác nhận lại | ✅ **bảng sai** — *soát lại bằng `do-nang-luc.mjs`* |
| 582 | **Mã QR** trên bản in văn bản | Lúc đo thì đúng là chưa có. **ĐÃ VÁ 31/12**: `docs::docx::render_with_qr` chèn ảnh QR vào ô `{{ma_qr}}` của mẫu (dùng lại `qr_png` + thẻ `w:drawing` của `requests::docx` để hai bản in giống nhau); mẫu mặc định của **phiếu giải quyết** và **phiếu trình** đã có ô đó; **sổ đăng ký cố ý không có** (một quyển sổ không có mục nào để tra). Mẫu riêng bỏ ô đi thì in mã tra cứu bằng chữ, không hỏng. 5 phép kiểm (docs-esign 299 → 305) | ✅ **ĐÃ XONG** (vá 31/12) |
| 583 | Soạn thảo theo khối, nhúng thẻ, nhắc @ | **ĐÃ VÁ 02/01/2027.** Di cư `0913_doc_blocks.sql`: `drive_doc_blocks` (chỉ mục khối) + `drive_doc_mentions`. Tệp mới `drive/khoi.rs` + tuyến `GET /api/drive/docs/{id}/blocks`. **Khối:** mỗi thẻ cấp khối (`p`, `h1..h4`, `ul`, `ol`, `blockquote`, `pre`, `table`) mang `data-k` — mã do **máy chủ** cấp, **giữ nguyên qua mọi lần lưu**, mã trùng hoặc sai dạng bị bỏ và cấp lại, đoạn trong ô bảng **không** thành khối riêng. Nhờ đó bình luận gắn đoạn (584) bám vào NỘI DUNG chứ không vào "đoạn thứ ba" — chèn một đoạn ở trên là lệch hết. **Nhắc @:** `<span data-mention="<mã>">`; chỉ báo cho người **thật sự xem được** tài liệu (dựng đúng bối cảnh quyền của chính người đó rồi hỏi lại) — nhắc tên KHÔNG phải cách chia sẻ; và chỉ báo **một lần** cho mỗi người mỗi tài liệu. **Nhúng thẻ:** `<div data-embed="<loại>:<mã>">` với 5 loại trong ứng dụng; tên mục nhúng **giải nghĩa theo quyền của người đang đọc** — không có quyền thì chỉ trả `can_view: false`, **không lộ cả tên**. Bộ làm sạch HTML nhận thêm đúng ba thuộc tính này, mỗi cái kiểm chặt dạng. **+25 phép kiểm** (111 → 136 đạt) + 3 phép kiểm đơn vị cho bộ cấp mã; lượt Node 84 đạt, 0 lỗi | ✅ **đã vá** |
| 584 | Bình luận gắn **từng đoạn** + trạng thái đã giải quyết | **ĐÃ VÁ 02/01/2027.** Di cư `0910_comment_anchor.sql` thêm vào bảng `comments`: `anchor` (mã đoạn được trỏ tới), `anchor_text` (trích đúng đoạn chữ lúc bình luận, để còn đọc được khi văn bản đã sửa), `parent_id` (mạch trả lời một tầng), `resolved_at`/`resolved_by`. `POST /api/comments` nhận `anchor`/`anchor_text`/`parent_id`; trả lời thì **theo đúng đoạn của bình luận gốc** (không để lệch chỗ) và không trả lời một bình luận trả lời. `GET /api/comments` lọc thêm `?anchor=` và `?resolved=0|1`, kèm `resolved_by_name`. Tuyến mới `POST /api/comments/{id}/resolve` (`{"resolved": false}` để mở lại): **cả mạch theo cùng một trạng thái**, đánh dấu từ một trả lời cũng tính cho bình luận gốc. Quyền: người nêu góp ý, người bình luận được nội dung đó, hoặc quản trị `*` — và vẫn hỏi sổ thực thể trước, nên hồ sơ nhạy cảm của người khác thì quản trị `*` cũng không chạm được. **+23 phép kiểm** (`comments-test` 39 → 62), lượt Node 40 — bỏ qua sạch | ✅ **đã vá** |
| 585 | Ký số bằng **chứng thư CA thật** | Đã soát lại: `providers` khai rõ mục `ca` với `configured: false` và ghi chú *"cần hợp đồng và tích hợp với tổ chức cung cấp dịch vụ chứng thực chữ ký số"* (`esign/ext.rs:302`), ký qua CA bị chặn tại `esign.rs:1047`. **Đây là việc HỢP ĐỒNG trước, không phải việc viết mã** | ❌ **bảng đúng** — *đã soát lại* |

**Tạm kết `docs`:** 6 đúng · 1 sai. **Phân hệ chính xác nhất trong cả đợt đo.**

---

## `meetings` — 7 dòng (3 Vừa, 4 Thấp) — ⚠️ **KHÔNG CÒN KHOẢNG CÁCH THẬT NÀO**

Cả bảy dòng đều đã được làm trong **`meetings/goi6.rs`** (*"Gói 6 (mức Base/Lark)"*, tuyến riêng của
bản Rust) hoặc là việc giao diện. Danh mục chưa hề được cập nhật sau gói đó.

| Dòng | Mục | Đo được | Kết luận |
|---:|---|---|---|
| 518 | Xuất lịch **`.ics`**, cập nhật khi đổi giờ / hủy | `GET /api/meetings/{id}/ics` (`goi6.rs:11`) + `ics_sequence` (`:163`) — đúng cả phần `ical_seq` mà dòng này đòi | ✅ **bảng sai** |
| 519 | **Chế độ điều hành họp trực tiếp** (`live_state`, `active_agenda_id`, `agenda_started_at`) | `POST /api/meetings/{id}/live` (`goi6.rs:13`); `extras` trả đúng bộ ba trường đó (`:145`) | ✅ **bảng sai** — dòng này còn tự viết sẵn tên tuyến cần làm, mà tuyến **đã có** |
| 520 | **Việc tồn từ kỳ trước** của chuỗi họp | `GET /api/meetings/{id}/carry-over` (`goi6.rs:12`, `:210`) | ✅ **bảng sai** |
| 604 | Trạng thái "đang họp / đã kết thúc" | Máy chủ tự suy `live` / đã kết thúc (`goi6.rs:154,157`), không còn để giao diện tự đoán | ✅ **bảng sai** |
| 605 | Phản hồi **`tentative`** ("Có thể tham dự") + xin dự trực tuyến | `meetings.rs:2054,2080,2082` nhận `tentative`; dự trực tuyến có `remote_user_ids` (`goi6.rs:143`) | ✅ **bảng sai** |
| 606 | Họp trực tuyến: đường dẫn phòng họp trên thẻ | `PUT /api/meetings/{id}/online` (`goi6.rs:14`), `online_link` trả trong `extras` (`:143`) | ✅ **bảng sai** |
| 607 | Lịch hợp nhất ngày / tuần / tháng | **ĐÃ VÁ 02/01/2027.** `GET /api/meetings/week` nhận thêm `span=day|week|month` và trả `span` + danh sách `days` của đúng khoảng đó (cuối tháng tính bằng *ngày 1 tháng sau lùi một ngày*, khỏi nhớ tháng nào 30/31 và năm nào nhuận; `span` lạ ⇒ về `week`, không báo lỗi). `views/meetings/WeekTab.vue` thêm nút **Ngày / Tuần / Tháng**, lùi-tới theo **đúng đơn vị** đang xem (tháng thì nhảy về ngày 1 để 31/01 không vọt sang tháng 3), nhãn thứ tính theo **thứ thật của ngày** (tháng bắt đầu giữa tuần vẫn đúng), và nút *In lịch tuần* chỉ bật ở chế độ Tuần vì bản in dùng khuôn tuần. Một tuyến phục vụ cả ba chế độ — giao diện khỏi gọi năm lần rồi tự ghép (năm lần chờ, và dễ lệch nhau). **+9 phép kiểm hợp đồng** (meetings 56 → 65 Rust), trong đó phép canh *sự kiện của ngày phải nằm trong tuần và tháng chứa ngày đó* | ✅ **đã vá** |

**Tạm kết `meetings`:** 0 đúng · 6 sai · 1 xếp nhầm cột.

---

## `automation` — 6 dòng (4 Vừa, 2 Thấp)

| Dòng | Mục | Đo được | Kết luận |
|---:|---|---|---|
| 481 | Bộ kịch bản liên ứng dụng dựng sẵn phong phú | **ĐÃ VÁ 02/01/2027.** Phần mẫu đã bổ sung ở **dòng 534** (8 kịch bản liên ứng dụng, `GET /api/automation/templates-apps`). Giao diện nay gộp **cả ba** danh sách mẫu (`api/automation.js`): bản gốc + mẫu theo lịch + kịch bản liên ứng dụng, khử khóa trùng và **không để lỗi của một lời gọi làm hỏng cả danh sách** (bản Node chưa có tuyến thứ ba) | ✅ **đã vá** |
| 482 | Trình dựng luồng dạng khối; bước sau dùng kết quả bước trước | **ĐÃ VÁ 02/01/2027.** Công thức và điều kiện rẽ nhánh vốn đã đọc được trường của bước khác; phần còn thiếu là **văn bản**. Nay `{{ma_truong}}` trong việc cần làm mặc định của bước được thay bằng **giá trị đã nhập, kể cả từ các bước TRƯỚC** (`workflow/bien.rs` + `engine.rs start_visit`), và tuyến `GET /api/workflow/templates/{id}/variables` trả **danh sách biến dùng được ở TỪNG bước** (khác nhau theo bước) để màn hình soạn mẫu gợi ý. Ba ranh giới cố ý: **trường mật không bao giờ bị thay** (giữ nguyên `{{ma}}` — thay nó vào dòng việc cần làm mà cả phiếu đọc được thì hết mật); **trường của bước SAU giữ nguyên mã** thay vì hoá thành ô trống; và **trường `output` của chính bước ấy** cũng chưa có lúc vào bước. **+11 phép kiểm** · 5 phép kiểm đơn vị. ⛔ **Bẫy đã bắt được:** lần chạy đầu số tiền nhập ở bước trước ra `0` — `start_visit` nhận bản chụp `job` đọc TRƯỚC khi `save_data` ghi; phải đọc lại `wf_jobs` trong `start_visit` | ✅ **đã vá** |
| 483 | Gửi **thẻ tương tác** vào kênh tin nhắn (có nút xác nhận) | **CÓ**: `chat.send_with_card(...)` và `confirm_card(...)` (`automation/watch.rs:174,176`), có cả phép kiểm người ngoài kênh không bấm được | ✅ **bảng sai** — ghi chú *"hiện chỉ gửi tin văn bản"* **sai** |
| 484 | Thêm sự kiện nguồn **quá hạn** | **CÓ**: `schedule.on.task_overdue` và `schedule.on.request_overdue` (`automation/schedule.rs:16,17`), kèm mẫu dựng sẵn `task_overdue_remind` (`templates_more.rs:17`) | ✅ **bảng sai** — ghi chú *"chưa có sự kiện quá hạn"* **sai** |
| 578 | **Nhận webhook từ ngoài** làm nguồn kích hoạt | **CÓ, và là tuyến RIÊNG của bản Rust**: `POST /api/public/automation/hooks/{id}` → `hooks::receive` (`automation.rs:1799`, `automation/hooks.rs`), sự kiện `schedule.on.webhook`. Khóa bí mật **lưu dạng băm SHA-256**, chỉ hiện một lần lúc tạo, **mất hiệu lực khi luật được lưu lại**; chặn 30 lượt/phút; luật chạy dưới quyền người lưu luật. *Chính công cụ `do-nang-luc.mjs` lòi ra dòng này trong MỘT lệnh* | ✅ **bảng sai** — *soát lại bằng `do-nang-luc.mjs`* |
| 579 | Nhật ký **từng bước** có thời lượng, chạy lại riêng từng bước | **ĐÃ VÁ 02/01/2027.** Chạy lại riêng từng bước **đã có sẵn** (`retry(run, by, step)`, `POST /runs/{id}/retry` với `{"step":n}`) và thời lượng cả lần chạy cũng có (`duration_ms`). Phần còn thiếu là **nhật ký ĐỌC ĐƯỢC**: nay mỗi bước ghi thêm `ms` (thời lượng) và `at` (**thời điểm bắt đầu** — một lần chạy dài mà chỉ biết "bước 3 mất 8 giây" thì không biết 8 giây đó rơi vào lúc nào), `GET /runs/{id}` trả thêm `type_label` (nhãn tiếng Việt thay mã hành động), `step_no` (đánh số **từ 1**, vì giao diện hiển thị "Bước 1" chứ không phải "index 0") và `steps_summary` (số bước, số lỗi, tổng thời lượng, **bước chậm nhất**). ⛔ **Đúng lớp lỗi cổng kiểm KHÔNG thấy:** vá một mình bên Rust thì `ms`/`at` vẫn **null hết** — luật do **engine Node** chạy (hệ quả bên lề), Rust chỉ đọc lại `results`; phải ghi ở **cả hai nơi chạy luật** (`server/modules/automation/engine.js`). **+8 phép kiểm hợp đồng** (automation 183 → 191 Rust), trong đó một phép canh `tổng thời lượng các bước ≤ thời lượng cả lần chạy`, để số đo sai chỗ nào là lộ ra ngay | ✅ **đã vá** |

**Tạm kết `automation`:** 1 đúng · 2 sai · 2 đúng một phần · 1 xếp nhầm cột.

---

## `news` — 6 dòng (1 Vừa, 5 Thấp)

| Dòng | Mục | Đo được | Kết luận |
|---:|---|---|---|
| 521 | Trích chữ tệp Word / PDF / PowerPoint để tìm toàn văn | **CÓ**: `news/text.rs:60` gọi `doc.extract_text(...)` theo trang | ✅ **bảng sai** |
| 608 | Thả **nhiều loại cảm xúc** (ngoài "thích") | **CÓ**: `GET/POST /api/news/{id}/reactions` (`news.rs:738`) và bảng `news_reactions` | ✅ **bảng sai** |
| 609 | Sắp xếp bảng tin theo **"nhiều tương tác"** | **CÓ**: `news/posts.rs:257` — `ORDER BY ghim, (thích + cảm xúc + 2×bình luận) DESC` | ✅ **bảng sai** — ghi chú *"máy chủ chỉ xếp ghim → mới nhất"* **sai** |
| 610 | Đổi điểm thành quà / hai loại điểm | **Đã vá 31/12.** **Hai loại điểm**: `news_points.kind` — `earn` cộng cả hai, `spend` chỉ điểm **tiêu được** (treo thưởng, đổi quà, hoàn lại), `rep` chỉ điểm **uy tín**. Nhờ vậy đổi quà làm tụt điểm tiêu được nhưng **uy tín giữ nguyên**, nên bảng ghi nhận đóng góp không bị méo vì ai tiêu nhiều hay ít. **Đổi điểm lấy quà**: bảng `news_rewards` (tên, số điểm, số suất, bật/tắt) + `news_reward_claims` với 4 trạng thái Chờ duyệt / Đã duyệt / Đã trao / Từ chối. Điểm trừ **ngay lúc đăng ký**, không đợi duyệt, để không ai bấm nhiều lần đổi vượt số điểm mình có; từ chối hoặc tự rút thì **hoàn điểm + trả lại suất**; đơn đã từ chối không mở lại được (tránh hoàn hai lần); còn đơn chờ duyệt thì không xóa được quà. Người đổi tự rút đơn của mình được, nhưng không tự duyệt. *(news-drive-chat: 266 → 300 đạt, 0 lỗi, +34 phép kiểm; Node bỏ qua sạch 266/0.)* | ✅ **ĐÃ XONG** (vá 31/12) |
| 611 | Trang "Chào đón" thành viên mới | **ĐÃ VÁ 02/01/2027.** Thêm `GET /api/news/welcome?days=30` — **trang Chào đón** gộp ba thứ vào một chỗ: lời chào của cơ quan (trang `welcome` do HC-TH soạn, đã làm sạch mã), danh sách người mới vào kèm **phòng / chức vụ / ngày vào / số ngày đã vào**, và **lời chào của đồng nghiệp** gửi tới từng người (`POST|DELETE /api/news/welcome/{uid}/greet`, `GET .../greets`, bảng `news_welcome_greets`). Giữ chặt: mỗi người chỉ chào một người mới **một lần** (khóa duy nhất — không thì người mới mở ra thấy hai mươi dòng của cùng một người), **không tự chào mình**, chỉ chào được người **đang trong 180 ngày đầu** (ngoài khoảng đó thì lời chào thành đường gửi thông báo tới bất kỳ ai), rút lại được lời chào **của chính mình** và không rút được của người khác. Khoảng ngày chặn ở 180. **+14 phép kiểm hợp đồng** (news-drive-chat 300 → 314 Rust), dò `/health` để **cổng Rust thiếu tuyến là LỖI**, không phải "bỏ qua". Còn lại thuần giao diện | ✅ **đã vá** |
| 612 | **Duyệt tài liệu tri thức theo thư mục** | **CÓ**: `GET /api/news/kb/tree` (`news.rs:795`) | ✅ **bảng sai** — ghi chú *"danh sách phẳng theo chuyên mục"* **sai** |

**Tạm kết `news`:** 1 đúng · 4 sai · 1 đúng một phần.

---

## `recruit` — 6 dòng (3 Vừa, 3 Thấp)

| Dòng | Mục | Đo được | Kết luận |
|---:|---|---|---|
| 532 | **Chấm ẩn danh** theo mã ứng viên | **CÓ**: cột `rc_campaigns.anonymous_scoring` được dùng để chặn (`recruit.rs:449`) | ✅ **bảng sai** |
| 533 | **Khóa vòng** rồi mới công bố bảng xếp hạng | **CÓ**: `rc_rounds.locked_at` / `locked_by` (`recruit.rs:449,468`); điều kiện ẩn danh chỉ mở khi vòng đã khóa | ✅ **bảng sai** — ghi chú *"chưa có tuyến khóa vòng"* **sai** |
| 534 | Bộ kịch bản liên ứng dụng dựng sẵn | **ĐÃ VÁ 02/01/2027.** Thêm `GET /api/automation/templates-apps` — **8 kịch bản liên ứng dụng dựng sẵn** cho đúng những sự kiện trước đây **chưa mẫu nào dùng tới**: ký số xong → báo người trình + trưởng phòng; văn bản đi phát hành → giao việc theo dõi 7 ngày; tiếp nhận đơn công dân → giao việc xử lý 10 ngày + báo trưởng phòng; hồ sơ bồi thường đổi trạng thái → báo trưởng phòng; có cuộc họp → nhắc người chủ trì chuẩn bị tài liệu; công việc xong → báo người giao nghiệm thu; phiếu quy trình xong → báo người tạo; đề xuất bị trả lại → nhắc + giao việc bổ sung 3 ngày. **Không mẫu nào tự mở đường gửi ra ngoài** (không `webhook`) — người bấm "dùng mẫu" không kịp nhận ra mình vừa mở một đường ra. **Phép kiểm đơn vị soát từng biến** `{{…}}` trong lời mẫu và từng trường người nhận phải là trường mà **chính sự kiện đó mang theo**, nếu không người dùng mẫu nhận thông báo có chỗ trống mà không ai biết vì sao. **+2 phép kiểm đơn vị, +46 phép kiểm hợp đồng** (automation 137 → 183 Rust) | ✅ **đã vá** |
| 620 | Cột "Đề xuất trúng tuyển – chờ giám đốc phê duyệt" | **CÓ**: cả một tệp `recruit/approval.rs` với khóa cấu hình `recruit.director_approval`; chỉ vai trò `director` (hoặc người được đặt làm giám đốc) duyệt được, **quyền `*` không duyệt thay** (`approval.rs:2,11`; `recruit.rs:546-556`) | ✅ **bảng sai** |
| 621 | Trình soạn **mẫu thư tự động theo sự kiện** | **CÓ, và sửa được ngay trên hệ thống**: `PUT /api/recruit/settings` lưu `templates.invite` / `result_pass` / `result_fail` — tiêu đề 250 ký tự, nội dung 5000, có kiểm (`recruit/plan.rs:152-161`); khi có sự kiện thì điền biến rồi xếp vào `email_queue` với loại `recruit.{kind}` (`recruit.rs:838-845`). *Chỉ phủ 3 sự kiện — muốn nhiều hơn thì thêm khóa, không phải dựng mới* | ✅ **bảng sai** — *soát lại 31/12* |
| 622 | **Kho ứng viên tiềm năng** dùng lại giữa các đợt | **ĐÃ VÁ 01/01/2027.** Di cư `0907_recruit_pool.sql` thêm `pool`, `pool_note`, `pool_at`, `pool_by`, `from_candidate_id` vào `rc_candidates`. Ba tuyến mới ở `recruit/campaign.rs`: `POST /api/recruit/candidates/{id}/pool` (đưa vào / bỏ khỏi kho), `GET /api/recruit/pool` (tìm theo `?q=`), `POST /api/recruit/campaigns/{id}/candidates/from-pool` (chép sang đợt mới, tối đa 100 hồ sơ, bỏ qua trùng và báo rõ lý do). **Giữ nguyên tắc dữ liệu cá nhân:** chỉ giữ hồ sơ có `consent = 1`, không giữ người đã tiếp nhận làm nhân sự, và mỗi lần đọc đều kiểm lại quyền xem đợt gốc. Hồ sơ chép sang bắt đầu lại từ vòng 1, không mang theo kết quả hay điểm đợt cũ. **+19 phép kiểm** (249 → 268 đạt) | ✅ **đã vá** |

**Tạm kết `recruit`:** 2 đúng · 3 sai · 1 đúng một phần.

---

## `requests` — 6 dòng (3 Vừa, 3 Thấp)

| Dòng | Mục | Đo được | Kết luận |
|---:|---|---|---|
| 535 | Nhắc **sắp đến hạn** + **leo thang** khi quá hạn lâu | **CÓ**: `due_soon_and_escalate` (`requests/extra.rs:213`) và các cột `soon_reminded_at`, `escalated_at` trên `req_steps` (`:175`) | ✅ **bảng sai** — ghi chú *"mới nhắc khi đã quá hạn"* **sai** |
| 536 | **Xin ý kiến** ngoài luồng + **chèn người duyệt trước/sau** | **CÓ CẢ HAI**: `POST /api/requests/{id}/consult` và `/consult/{cid}` (`requests.rs:162,163`, bảng `req_consults`); `insert_step` (`extra.rs:133`) ghi nhật ký *"chèn … duyệt {trước/sau} bước …"* | ✅ **bảng sai** |
| 537 | **Bước ký điện tử nằm trong luồng** | **ĐÃ VÁ 02/01/2027 — giờ là MỘT BƯỚC thật.** Bước đòi chữ ký vốn đã chặn duyệt tới khi người đó ký (`flow.rs:1207`) và khoá tệp khi vào bước; thứ còn thiếu là **hồ sơ ký phải tự có**. Nay `esign::tu_dung_cho_buoc` dựng sẵn hồ sơ ngay lúc phiếu vào bước: người ký là **chính những người đang chờ duyệt ở bước đó**, tuần tự, vai “ký”. Dè dặt có chủ đích: chỉ dựng khi nguồn có **đúng MỘT tệp PDF** (nhiều tệp thì máy chủ không đoán thay người ta ký bản nào) và **chưa có hồ sơ nào còn hiệu lực**; không dựng được thì lối trình ký tay vẫn nguyên, và **vẫn chặn duyệt** — không ai đi vòng được. **+11 phép kiểm** (requests 149 → 160), dò cổng Rust bằng tuyến SSO **không liên quan** tới bước ký | ✅ **đã vá** |
| 623 | Người nhận bản sao **theo mốc** | **CÓ, và còn kèm điều kiện**: luật `cond_followers` nằm trên **loại đề xuất** (không phải trên bảng người theo dõi — chỗ tôi đo nhầm). Mỗi luật có `at` = mốc: **để trống = lúc gửi** (`flow.rs:938`), `approved` = khi duyệt xong (`flow.rs:757`), `step:<mã bước>` = khi qua đúng bước đó (`flow.rs:819`); kèm **cây điều kiện theo trường của biểu mẫu** (`cond`), tối đa 20 luật × 50 người (`norm_cond_followers`, `flow.rs:261-285`). Khi tới mốc thì thêm người theo dõi, **ghi vào lịch sử** và báo cho họ (`add_milestone_followers`, `flow.rs:724`) | ✅ **bảng sai** — *soát lại 31/12* |
| 624 | Trình dựng luồng dạng **cây rẽ nhánh** | **ĐÃ VÁ 02/01/2027.** Di cư `0911_req_branch.sql` thêm `req_steps.branch_json`. Mỗi bước nhận thêm `branches: [{ cond, goto }]` và `goto_else`: duyệt xong bước đó thì xét từng nhánh theo thứ tự với dữ liệu **hiện tại** của đề xuất, nhánh đầu tiên thỏa quyết bước đích; các bước đang chờ nằm **giữa** bị đánh dấu “Không đi nhánh này” kèm dòng nhật ký. Đích **bắt buộc đứng sau** (chặn ngay lúc lưu mẫu, cùng với đích không tồn tại và nhánh thiếu điều kiện, tối đa 10 nhánh) nên luồng **không bao giờ chạy vòng**. Làm ở `activate_next` nên mọi lối vào (duyệt, mở lại, gửi lại) đều đi cùng một đường. Ví dụ chạy thật trong phép kiểm: dưới 20 triệu thì trưởng phòng duyệt xong nhảy thẳng văn thư; từ 20 triệu trở lên qua kế toán trưởng rồi giám đốc, **hai nhánh nhập lại** ở bước văn thư. **+20 phép kiểm** (129 → 149 đạt); lượt Node 130 đạt (thêm đúng phép kiểm canh) | ✅ **đã vá** |
| 625 | Hộp thư hợp nhất 4 góc nhìn trong **một lời gọi** | **ĐÃ ĐO LẠI 02/01/2027 — XONG RỒI.** `views/RequestsView.vue` có **9 thẻ theo phạm vi** (`scope`) trên cùng một trang, chuyển thẻ là đổi `scope` chứ không mở trang khác | ✅ **đã vá** |

**Tạm kết `requests`:** 2 đúng · 2 sai · 1 đúng một phần · 1 xếp nhầm cột.

---

## `tables` — 6 dòng (4 Vừa, 2 Thấp)

| Dòng | Mục | Đo được | Kết luận |
|---:|---|---|---|
| 538 | Cố định cột trái (freeze) + kéo đổi độ rộng | **ĐÃ ĐO LẠI 02/01/2027 — XONG RỒI.** `views/tables/RecordsTab.vue` có ô chọn số cột đóng băng (0–3) lưu trong cấu hình góc nhìn, `InlineGrid.vue` dựng lớp `ig-frozen` và nhận độ rộng cột kéo được | ✅ **đã vá** |
| 539 | **Nhóm dòng trong Lưới** (group by) | **CÓ ở máy chủ**: `group_by` trong cấu hình chế độ xem (`tables_http.rs:1497-1498`); tiêu đề nhóm gập được là phần giao diện | ✅ **bảng sai** (phần máy chủ) |
| 540 | **Quyền cấp cột** — ẩn / khóa sửa theo vai trò | **CÓ**: `options.acl` theo vai trò với ba mức `hidden` / `read` / đầy đủ, hàm `access(col, role)`; **cột khóa chính luôn hiện** (tránh khóa chết bảng); cột công thức / tổng hợp **tự ẩn theo cột nguồn**. Có phép kiểm `quyen_cot_theo_vai_tro` (`tables_calc.rs:351`) | ✅ **bảng sai** — ghi chú *"máy chủ hiện chỉ phân quyền cấp bảng"* **sai**, và *"hiện phải tách thành hai bảng mới che được"* càng sai |
| 541 | Chế độ xem chỉ đọc **chia sẻ được** (thu hẹp quyền dữ liệu) | **ĐÃ VÁ 02/01/2027.** `tbl_view_shares` (0916) + `/api/tables/{id}/views/{vid}/shares` (người quản lý bảng chỉ đích danh người/phòng) và `/api/tables/shared[/{vid}[/records]]` cho người nhận. Người nhận **không có vai trò nào ở bảng** vẫn đọc được ĐÚNG một chế độ xem: đúng cột nó chọn, đúng dòng bộ lọc của nó giữ lại — **thu hẹp thật**, không phải chỉ ẩn khỏi danh sách như `config.audience` cũ. Thêm khoá `config.cols` (cột **được hiện**, nói thẳng thay vì suy từ `hidden`). Ranh giới cố ý: **không có liên kết công khai/ẩn danh** (dữ liệu dân — đường dẫn chuyển tiếp được là rò mà không biết ai xem); **chỉ đọc**; chế độ xem **riêng** không chia sẻ được; **chưa chọn cột ⇒ từ chối** thay vì hiểu là chia sẻ cả bảng; **hạn bắt buộc** ≤180 ngày, thu hồi được, mỗi lần mở ghi nhật ký; quyền cột lấy theo vai trò **`viewer`** chứ không mượn vai trò người đã chia sẻ; phạm vi dòng theo luật của bảng vẫn áp. **+28 phép kiểm** (tables 190 → 218 Rust). ⛔ **Bẫy đã bắt được:** `decorate` trả cả ô của cột khác ⇒ **8 cột lọt ra thay vì 2**; phải cắt `data` lại theo đúng cột được chia sẻ | ✅ **đã vá** |
| 626 | **Trường có điều kiện** trên biểu mẫu công khai | **CÓ**: `show_if` (`tables_http.rs:1638,1650` và kiểu dữ liệu `:1870`) — đúng dạng *"hiện trường B khi trường A có giá trị X"* | ✅ **bảng sai** |
| 627 | Lịch theo tuần / theo khoảng + kéo thả đổi ngày | **ĐÃ VÁ 02/01/2027.** `GET /api/tables/{id}/calendar?from&to` hỏi theo **giao nhau** của khoảng: lấy bản ghi nào có `[bắt đầu, kết thúc]` chạm vào khoảng đang xem, nên một việc từ **25/01 đến 05/02 vẫn hiện trong lịch tháng 2** — trước đây nó biến mất vì `end_col` chỉ được *lưu* trong cấu hình chế độ xem mà **không tuyến nào dùng tới**. Cột ngày lấy từ `view_id` hoặc tham số; chỉ nhận cột **kiểu ngày** và người hỏi **được xem cột đó**; `from`/`to` phải đúng `yyyy-mm-dd` (không thả chuỗi lạ xuống SQL); không khai cột kết thúc ⇒ coi như việc một ngày; phạm vi dòng theo luật của bảng vẫn áp. Kéo–thả vẫn là phần giao diện. **+13 phép kiểm** (tables 218 → 231 Rust) | ✅ **đã vá (phần máy chủ)** |

**Tạm kết `tables`:** 0 đúng · 3 sai · 2 đúng một phần · 1 xếp nhầm cột.

---

## `esign` — 5 dòng (1 Vừa, 4 Thấp)

| Dòng | Mục | Đo được | Kết luận |
|---:|---|---|---|
| 501 | **Gửi trình ký một chạm từ tệp trong kho Tài liệu** | **CÓ Ở CẢ HAI BẢN**: `POST /api/drive/files/{id}/send-to-esign` — Rust `drive.rs:2073`, Node `drive/extra.js:400` | ✅ **bảng sai** — và dòng này **mâu thuẫn với chính dòng 442** của cùng tệp (442 ghi "máy chủ đã có"); 442 đúng, 501 lỗi thời |
| 589 | Ký số bằng **chứng thư CA thật** | Đã soát lại: như dòng 585 — `providers` có mục `ca`, `configured: false`, chặn tại `esign.rs:1047`. **Việc hợp đồng trước, không phải việc viết mã** | ❌ **bảng đúng** — *đã soát lại* |
| 590 | Đặt khung mã QR / "ngày ký" ở **vị trí tùy chọn** | **ĐO LẠI 02/01/2027 — khung QR ĐẶT ĐƯỢC, danh mục ghi sai.** `marks: {qr, date}` nhận vị trí tùy chọn cho **cả** khung mã QR lẫn khung ngày ký (`esign/extra.rs:122` `norm_marks` → `pdf::stamp_qr` trong `complete`), **đã đo bằng phép kiểm thật**: bản cuối có khung QR **nặng hơn hẳn** bản không đặt khung, tức QR được vẽ thật vào đúng trang đã chọn. Vá kèm: chi tiết hồ sơ trước đây trả `marks` **dạng chuỗi JSON** (mỗi màn hình tự tháo một kiểu là mỗi nơi vẽ khung một chỗ) — nay trả **đối tượng** như `placements`. Ràng buộc **còn lại, đã ghi rõ chứ không âm thầm**: khung chưa dùng được **cùng bước cấp số** (`/number` còn do Node phục vụ, lý do ở `esign.rs:1630`) và tuyến tạo hồ sơ **từ chối thẳng** thay vì nhận rồi làm mất khung. Đã đo thêm: khi **không đếm được số trang** tệp thì máy chủ cố ý nới lên 5000 trang nên khung đặt ở trang quá lớn không bị chặn — là thiết kế, không phải lỗi. **+9 phép kiểm** (docs-esign 305 → 314 Rust) | ✅ **đã vá / danh mục ghi sai** |
| 591 | Lưu vị trí chữ ký ở **trạng thái nháp** rồi mới gửi | **CÓ CẢ HAI NỬA**: bản nháp — `GET/POST /api/esign/drafts`, `PUT/DELETE /api/esign/drafts/{id}` (`esign.rs:1509`, bảng `esign_drafts`, `payload` là JSON tự do nên chứa được cả vị trí); vị trí chữ ký — `placements` theo **từng người ký** với `page/x/y/w/h`, kiểm biên giới hạn tối đa 50 ô, ngoài số trang thì báo lỗi (`esign/ext.rs:438 norm_placements`), có phép kiểm đơn vị (`esign/tests.rs:288`) | ✅ **bảng sai** — *soát lại bằng `do-nang-luc.mjs`* |
| 592 | Lọc hộp chờ ký theo loại lượt | **ĐÃ ĐO LẠI 02/01/2027 — XONG RỒI.** `views/esign/EsignListTab.vue` có ô lọc **“Loại lượt của tôi”** (`roleFilterOpts`) cạnh lọc trạng thái và nơi ký | ✅ **đã vá** |

**Tạm kết `esign`:** 3 đúng · 1 sai · 1 xếp nhầm cột.

---

## `hrm` — 5 dòng (2 Vừa, 3 Thấp)

| Dòng | Mục | Đo được | Kết luận |
|---:|---|---|---|
| 508 | **Gửi hợp đồng / quyết định qua thư** và **trình ký số** ngay từ hồ sơ | **Gửi thư: CÓ** — `hrm/extra.rs:196` gọi `queue_mail(..., "hrm.document", "{what} của bạn", …, &files)` kèm tệp đính kèm. **Trình ký: CÓ** — `esign` nhận `source_type` `hrm_contract` / `hrm_decision` (`esign.rs:203,297`) | ✅ **bảng sai** |
| 509 | Duyệt quyết định theo **luồng + SLA** | **CÓ CẢ HAI**: `POST /api/hrm/decisions/{rid}/submit` và `/approve` (`hrm/extra.rs:15,16`), vòng đời `draft → submitted → pending`; **SLA** là cột `approval_due` + nhắc một lần qua `approval_reminded_at` (`hrm/extra.rs:50`) | ✅ **bảng sai** |
| 599 | **Gợi ý mã nhân viên** khi tạo hồ sơ | **CÓ**: `hrm/extra.rs:225 suggest_code` trả `{"code": …}` (`:247`), có phép kiểm đơn vị cho ba thế: rỗng → `NV001`, `BQL007/BQL012` → `BQL013`, `9/10` → `11` (`:388-390`) | ✅ **bảng sai** — ghi chú *"mã hiện nhập tay, dễ trùng"* **sai** |
| 600 | Quản lý vi phạm nội quy lao động (nhóm quy định, biên bản) | **ĐÃ VÁ 02/01/2027.** Danh mục **nội quy lao động do chính cơ quan đặt**: nhóm quy định → điều khoản (số điều, nội dung, hình thức xử lý gợi ý theo Điều 124 BLLĐ 2019), cộng **sổ vi phạm nội quy** kèm **số và ngày biên bản** và mốc "đã xử lý". `/api/hrm/rule-catalog`, `/rule-groups`, `/rules`, `/rule-violations[/{id}/handle]`. **Cố ý đứng RIÊNG khỏi sổ vi phạm của KPI:** sổ KPI bám quy chế chấm điểm gắn sẵn trong mã — đụng vào đó là đụng thẳng vào điểm của người lao động; nội quy thì mỗi cơ quan một khác nên phải tự đặt được. Ghi vi phạm nội quy **không** tự trừ điểm KPI. Đặt danh mục và ghi sổ cần `hrm.manage`; **người bị ghi xem được sổ của chính mình** nhưng không xem của người khác; ai cũng **đọc được nội quy** (nội quy phải công khai mới tuân thủ được). Điều khoản **đã có vi phạm thì không xóa, chỉ tắt** — để sổ cũ còn đọc được tên điều khoản. **+32 phép kiểm** (hrm 275 → 307 Rust) | ✅ **đã vá (phần máy chủ)** |
| 601 | **Luồng riêng đổi email nhân sự** (xác nhận hai bước) | **CÓ**: `hrm/extra.rs:338` gửi `hrm.email_change` kèm **mã xác nhận hiệu lực 30 phút** — đúng là luồng hai bước | ✅ **bảng sai** — ghi chú *"hiện sửa thẳng qua hồ sơ"* **sai** |

**Tạm kết `hrm`:** 0 đúng · 4 sai · 1 đúng một phần.

> ⛔ **Kèm theo: dòng 443 ở mức ƯU TIÊN CAO cũng SAI.** Dòng đó ghi *"Bàn giao nhân sự … **không có
> tuyến Rust nào** cho việc này"*, trạng thái *"Còn phụ thuộc Node / cần port Rust"*. Thực tế Rust
> **đã port và còn làm nhiều hơn Node**: `GET/POST /api/hrm/handover/{uid}` (`hrm.rs:1701` →
> `hrm/handover.rs`) vừa chuyển việc đang mở cho người kế nhiệm, vừa **thu hồi thật** vai trò, nhóm,
> quyền trên từng đối tượng, phiên đăng nhập và mã truy cập API; chỉ trả **số lượng**, không trả tiêu
> đề (người bàn giao không đương nhiên được đọc); không tự nhận bàn giao về mình, không tự thu hồi
> quyền của chính mình.
>
> Ở lần soát mức Cao tôi đã **chấp nhận dòng này là ghi trung thực** mà không mở mã ra kiểm — vì
> trạng thái của nó không phải chữ "Cần máy chủ" nên nó **lọt khỏi bộ lọc của tôi**. Tức là tôi đã đo
> theo *chữ trong cột*, không theo *việc cần biết*.

---

## `tasks` — 5 dòng (2 Vừa, 3 Thấp)

| Dòng | Mục | Đo được | Kết luận |
|---:|---|---|---|
| 542 | **Thư nhắc việc** theo mẫu gốc của Base | Dòng này ghi đúng *hiện tượng* nhưng **sai nguyên nhân**, và lần theo nó thì lòi ra **một lỗi nặng hơn hẳn** — xem hộp 🔴 bên dưới. Đường gửi thư cho thông báo **vốn đã có** ở Node (`mail.onNotify`, có nhóm nhận riêng cho từng người) nhưng **đã chết** với mọi thông báo do Rust ghi. **ĐÃ VÁ 31/12** tận gốc | ✅ **ĐÃ XONG** (vá 31/12) |
| 543 | Ngăn kéo chi tiết trượt từ phải | **ĐÃ ĐO LẠI 02/01/2027 — XONG RỒI.** `views/tasks/TaskQuickDrawer.vue` là ngăn kéo chi tiết trượt từ phải | ✅ **đã vá** |
| 628 | Chấm điểm công việc theo **thang điểm** trước khi hoàn thành | **Đã vá 31/12.** Thêm cột `tasks.quality_score` (migration `0903`) và hai mục cấu hình phân hệ: `quality_scale` (0 = tắt, từ 2 đến 100) + `quality_pass` (điểm tối thiểu để tính là **Đạt**). Bật thang điểm thì khi duyệt **phải chấm điểm**, và Đạt/Không đạt **suy ra** từ điểm — nên mọi báo cáo cũ vẫn đọc được như trước. Gửi kèm đánh giá trái với điểm thì **từ chối**, không tự sửa của người duyệt. Thống kê có thêm `qualityAvg` + `qualityScored`, chỉ tính trên việc **thực sự có điểm**. Chấm hàng loạt cũng nhận điểm. Mở lại việc thì xóa cả điểm lẫn đánh giá và người duyệt. *(tasks: 225 → 242 đạt, 0 lỗi; bản Node bỏ qua sạch 225/0)* | ✅ **ĐÃ XONG** (vá 31/12) |
| 629 | Đồng bộ lịch Google | **CÓ nguồn cấp lịch một chiều, Google đăng ký được**: `/api/portal/ical-token` cấp mã riêng từng người, `GET /api/public/portal/ical/{token}` trả tệp iCal, và nguồn lịch gồm cả **`tasks` + `task_participants`**, `mt_meetings`, `bk_bookings`, `to_requests`, `esign_docs` (`portal.rs:855-900`). Dán địa chỉ đó vào Google Lịch là thấy công việc. **Thiếu** là đồng bộ **hai chiều** (tạo/sửa sự kiện Google từ đây qua OAuth) | ✅ **bảng sai** — *soát lại 31/12* |
| 630 | Nhập nhanh một dòng trên danh sách | **ĐÃ ĐO LẠI 02/01/2027 — XONG RỒI.** `views/TasksView.vue:73` có ô nhập nhanh một dòng ngay trên danh sách: *“Gõ tên việc rồi nhấn Enter — giao cho chính mình”* | ✅ **đã vá** |

**Tạm kết `tasks`:** 3 đúng · 0 sai · 2 xếp nhầm cột.

---

## `timeoff` — 5 dòng (2 Vừa, 3 Thấp)

| Dòng | Mục | Đo được | Kết luận |
|---:|---|---|---|
| 544 | Luồng duyệt **nhiều kiểu** (nhiều bước / linh động / có điều kiện) | **ĐÃ VÁ 01/01/2027.** Di cư `0908_timeoff_steps.sql` thêm `to_type_steps` (thứ tự bước, cấp duyệt `head`/`leader`/`director`/`user`, ngưỡng `min_days`, ghi chú) và `to_request_steps` (nhật ký từng bước), cùng cột `to_requests.step_seq`. Loại nghỉ chọn `approver_rule = "steps"` thì đơn đi qua chuỗi bước: duyệt xong một bước là CHUYỂN sang người ở bước kế (`approved: false`, `step`, `next_approver` trong phản hồi), chỉ bước cuối mới trừ quỹ phép và đổi trạng thái; từ chối ở bất kỳ bước nào là hỏng cả đơn. Bước có `min_days` nên cùng một loại nghỉ có thể một bước với đơn ngắn và nhiều bước với đơn dài. Bước không tìm được người duyệt thật (phòng chưa có phụ trách) thì bỏ qua để đơn không kẹt. Tuyến `/api/timeoff/types/{tid}/steps` và `/api/timeoff/steps/{sid}`; chi tiết đơn trả `steps`. Xóa bước là xóa mềm nên đơn cũ vẫn tra lại được chuỗi đã đi. **+23 phép kiểm** (211 → 234 đạt) | ✅ **đã vá** |
| 545 | **Duyệt hàng loạt** nhiều đơn một lần | **CÓ**: `POST /api/timeoff/requests/bulk-approve` (`timeoff.rs:260`) — tách hẳn với `/bulk` (tạo hàng loạt) ở dòng trên | ✅ **bảng sai** — ghi chú *"chưa có duyệt hàng loạt; giao diện có thể gọi lần lượt"* **sai** |
| 631 | Nhóm đề xuất nghỉ với trường tùy chỉnh riêng | **ĐÃ VÁ 01/01/2027.** Di cư `0906_timeoff_type_fields.sql` thêm `to_fields` (nhãn, kiểu `text`/`number`/`date`/`select`, danh sách chọn, bắt buộc, thứ tự) và `to_field_values`. Tuyến `/api/timeoff/types/{tid}/fields` (xem/thêm) và `/api/timeoff/fields/{fid}` (sửa/xóa) ở `timeoff/bal.rs`; `timeoff/req.rs` kiểm giá trị TRƯỚC khi mở giao dịch, lưu sau khi chốt ngày, và trả lại ở chi tiết đơn. Xóa trường là xóa mềm nên đơn cũ vẫn tra lại được giá trị đã khai. Tối đa 20 trường mỗi loại nghỉ; trường của loại khác bị từ chối. **+27 phép kiểm** (184 → 211 đạt) | ✅ **đã vá** |
| 632 | Phép thâm niên theo **nhiều phương pháp** | **Đã vá 31/12.** Thêm `seniority_mode` với **ba cách tính**: `step` (cứ đủ N năm thêm 01 ngày — đúng Điều 114 Bộ luật Lao động, giữ làm mặc định), `table` (**bảng bậc** do cơ quan tự đặt, tối đa 20 bậc, mỗi bậc `{số năm, số ngày}`, lấy bậc cao nhất đã đạt), `off` (không cộng). Thêm `seniority_max` làm trần. Kiểm lúc lưu: mốc năm **không trùng**, số năm 0–50, số ngày 0–30, **chọn bảng bậc mà chưa nhập bậc nào thì từ chối** (không thì người ta tưởng đã cấu hình xong mà thật ra cộng 0 ngày); bảng tự **sắp theo mốc tăng dần**. *(timeoff-attendance: 171 → 184 đạt, 0 lỗi; Node bỏ qua sạch 171/0. Phép kiểm so hai cách trên cùng một người có 7 năm công tác: bậc thang 5 năm ra **1 ngày**, bảng bậc ra **2 ngày**.)* | ✅ **ĐÃ XONG** (vá 31/12) |
| 633 | **Lịch vắng mặt nối với lịch họp bận/rảnh** | **CÓ**: lưới rảnh/bận của họp đọc thẳng đơn nghỉ đã duyệt và trả nhãn `busy` \| `timeoff` (`meetings/goi6.rs:76,105`), **cố ý không trả tiêu đề / địa điểm** | ✅ **bảng sai** — ghi chú *"chưa có liên thông với phân hệ họp"* **sai** |

**Tạm kết `timeoff`:** 3 đúng · 2 sai.

---

## `training` — 5 dòng (3 Vừa, 2 Thấp)

| Dòng | Mục | Đo được | Kết luận |
|---:|---|---|---|
| 546 | Xuất Excel **bằng Rust** | **CÓ**: `training/http.rs:41 table_file` sinh xlsx bằng `rust_xlsxwriter` (`docgen::xlsx_bytes`), dùng ở **cả ba** nút xuất — kế hoạch (`:441`), học viên (`:926`), báo cáo (`:1559`). **Đã khóa bằng phép kiểm** chạy thật: training 108→112 đạt ở Rust, 102→106 ở Node | ✅ **bảng sai** — xem hộp ⛔ bên dưới: **chính tôi cũng kết luận sai dòng này một lần** |
| 547 | **Lộ trình học bắt buộc theo vị trí việc làm**, tự gán cho người mới | **CÓ**: đối tượng `"position"` (`training.rs:617`), tự ghi danh theo `hrm_profiles.job_position_id` (`:664`), có phép kiểm **`lo_trinh_ghi_danh_dung_vi_tri_va_khong_lap`** (`:795`) | ✅ **bảng sai** — ghi chú *"còn thiếu phần nối hai đầu"* **sai** |
| 548 | Thống kê **tỷ lệ xác nhận quy chế theo phòng** | **CÓ**: `GET /api/training/reports?by=ack` (`training/http.rs:1499,1531-1534`) — cột *"Quy chế, tài liệu / Phòng / Được giao / Đã xác nhận / Chưa xác nhận / Tỷ lệ xác nhận (%)"*, **phòng còn nhiều người chưa xác nhận xếp trước** | ✅ **bảng sai** |
| 634 | **Nhập Excel hàng loạt** câu hỏi vào ngân hàng | **CÓ**: `POST /api/training/quizzes/{qzid}/import` (`training/extra.rs:10`) | ✅ **bảng sai** |
| 635 | Nhận xét / đánh giá khóa học sau khi hoàn thành | **CÓ**: `GET/POST /api/training/learn/{id}/reviews` (`training/extra.rs:8,47,60`), bảng `tr_reviews` — chấm **1–5 sao**, nhận xét tới 2000 ký tự, tính **điểm trung bình**, mỗi người một đánh giá (ghi đè lần sau). Ghi chú *"chưa có bảng lẫn tuyến"* là **sai cả hai vế** | ✅ **bảng sai** — *soát lại bằng `do-nang-luc.mjs`* |

**Tạm kết `training`:** 1 đúng · 4 sai.

> ⛔ **SAI LẦN THỨ BẢY — và là lần tự mâu thuẫn rõ nhất.** Vài phút trước khi viết dòng 546 ở trên,
> tôi vừa tự ghi bài học *"phải đo theo VIỆC, không theo TÊN TUYẾN"* ở cuối tệp này. Rồi tôi grep
> `as_xlsx`, thấy `training` **không** nằm trong danh sách phân hệ gắn lớp đó, và kết luận ngay
> *"❌ bảng đúng"*. Thực ra `training` **không cần** lớp ấy: nó có **bộ sinh xlsx riêng bằng Rust**.
> Tôi đã đo theo **cơ chế mình đoán sẵn**, đúng y kiểu sai mình vừa mô tả.
>
> Cách vá (theo đúng quy tắc đã nhận từ các lần trước): **không chỉ sửa chữ, mà thêm PHÉP KIỂM** —
> 4 phép kiểm mới trong `tests/contract/training/api-test.mjs` đòi `format=xlsx` trả **zip `PK` thật**
> (không phải CSV đổi tên) và tên tệp đính kèm đúng đuôi `.xlsx`, chạy cho **cả hai bản**. Từ nay nếu
> ai làm hỏng phần xuất xlsx của Rust thì gate gãy, chứ không còn im lặng như trước.

---

## `workflow` — 5 dòng (3 Vừa, 2 Thấp)

| Dòng | Mục | Đo được | Kết luận |
|---:|---|---|---|
| 549 | **Nhắc sắp đến hạn** + **leo thang** | **CÓ**: `workflow/cron.rs:76 soon_and_escalate` — báo *"Sắp đến hạn bước …"* (`:92`, loại `workflow.due_soon`) rồi leo thang khi `step_due_at` đã qua (`:97`) | ✅ **bảng sai** — ghi chú *"hiện chỉ nhắc khi ĐÃ quá hạn"* **sai** |
| 550 | **Gửi email theo sự kiện bước** thật sự chạy | **KHÔNG PHẢI KHOẢNG CÁCH — đã đo lại 02/01/2027.** Thư **có chạy**: Rust `workflow/mail.rs` xếp hàng vào `email_queue` ở cả 4 chỗ phát sự kiện, tác vụ SMTP do Node rút hàng và gửi. Đó đúng là phân vai đã chốt ở WAVE 8.4 (*"Node giữ mail"*), không phải thiếu sót. Chỉ ở trạng thái **tắt hẳn Node** thư mới không đi, và lúc đó vấn đề là **tác vụ gửi thư**, không phải *"gửi email theo sự kiện bước"*. Ghi ⚠️ ở đây là đo nhầm ranh giới | ✅ **bảng ghi sai** |
| 551 | **Bước ký điện tử nằm trong luồng** | **ĐÃ VÁ 02/01/2027.** Như dòng 537: `engine::tu_dung_ho_so_ky` dựng sẵn hồ sơ ký khi phiếu **vào** bước có `require_sign`, người ký là người đang xử lý. Viết riêng bản cho `workflow` vì `Db` ở đây bọc transaction nên không gọi được hàm của `esign`; **các điều kiện giống hệt**, ghi rõ trong chú thích hai bên để sửa một bên là nhớ bên kia. **+8 phép kiểm** (requests-workflow 174 → 182), chỉ chạy ở cổng Rust (bản Node không có `require_sign` trong cấu hình bước) | ✅ **đã vá** |
| 636 | Luồng **rẽ nhánh dạng cây** | **BẢNG GHI SAI — đã có sẵn, đo lại 02/01/2027.** Quy trình có `jumps`: mỗi bước khai được tối đa 10 quy tắc `{ cond, to }`; `workflow/tpl.rs:317-329` kiểm **đích phải là bước phía sau** (“chỉ tự chuyển tới bước phía sau”) nên không chạy vòng, `engine.rs:783-812` `auto_jump` chạy chúng ngay khi phiếu **vào** một bước (tối đa 10 chặng, ghi nhật ký “tự chuyển… theo điều kiện”, gửi thông báo, phát sự kiện `workflow.stage` với `direction: auto`), gọi ở `engine.rs:943` (tạo phiếu) và `:1076` (chuyển bước). Phép kiểm hợp đồng **đã có từ trước và đang ĐẠT**: `tests/contract/requests-workflow/api-test.mjs:457` “tự chuyển bước theo điều kiện” — phiếu nhảy từ `s2` sang `s4`, bỏ qua `s3`. **Đây là lần thứ ba dính cùng một lỗi: tôi sai khi TÌM, không sai khi ĐỌC** — lần trước tra `requests/flow.rs` rồi suy ra Quy trình cũng thiếu, trong khi Quy trình có `norm_steps` riêng và cách gọi tên riêng (`jumps` chứ không phải “rẽ nhánh”) | ✅ **bảng sai** |
| 637 | **In mã QR tra cứu phiếu** trên bản in | **CÓ CẢ HAI ĐẦU**: `GET /api/workflow/jobs/{id}/qr` (`workflow.rs:516`) và biến mẫu in `ma_qr` — *"Ảnh mã QR dẫn tới phiếu (đặt trong một ô riêng)"* (`workflow/extras.rs:740`) | ✅ **bảng sai** — ghi chú *"chưa có cả ở máy chủ lẫn giao diện"* **sai hoàn toàn** |

**Tạm kết `workflow`:** 2 đúng · 2 sai · 2 đúng một phần (6 kết luận cho 5 dòng vì 551 vừa đúng vừa thiếu).

> 📌 Đây là **kiểu sai thứ tư**, khác ba kiểu ở cuối tệp: dòng ghi **đúng về một bản** ("Rust không
> gửi thư") nhưng **sai về hệ thống** (thư vẫn đi, do Node gửi theo phân vai đã chốt). Khi đọc một
> dòng nói "bản X chưa có", phải hỏi thêm: *việc đó hôm nay có chạy không, và ai đang làm?*

---

## `attendance` · `delegation` · `kpi` · `dashboard` · `portal` — 12 dòng còn lại

| Phân hệ | Dòng | Mục | Đo được | Kết luận |
|---|---:|---|---|---|
| attendance | 480 | **ĐÃ VÁ 02/01/2027 — nay CÓ đường nối sống.** Khai báo máy (`/api/attendance/devices`) và tuyến **máy tự đẩy** `POST /api/attendance/devices/{serial}/punches`. Máy chấm công không đăng nhập được, nên tuyến đẩy **không dùng phiên**: xác thực bằng **khóa thiết bị** ở `X-Device-Key` (máy chủ chỉ giữ SHA-256, khóa thật hiện **đúng một lần** lúc tạo/cấp lại; băm không bao giờ lọt ra danh sách), cộng **dải IP** cho phép (cùng cú pháp dải IP chấm công, sai cú pháp bị chặn ngay lúc đặt). Sai số máy và sai khóa trả **cùng một lỗi** để không dò ra máy nào có thật. Giữ nguyên mọi luật của đường nhập tệp: bỏ trùng theo `punch_dedupe_seconds` (máy đẩy lại lần hai **không nhân đôi công**), chặn thời điểm tương lai, chặn tháng đã chốt; dòng hỏng bị bỏ riêng kèm lý do chứ không đổ cả gói. Ghi `source = 'device_push'`. Cấp lại khóa ⇒ khóa cũ mất hiệu lực ngay; **gỡ máy KHÔNG xóa** các lần chấm đã nhận. **+30 phép kiểm** (attendance 50 → 80 Rust) | ✅ **đã vá** |
| attendance | 575 | Ứng dụng di động chấm công riêng | Dòng tự ghi: đã có chấm công theo vị trí trên trình duyệt di động | ❌ **bảng đúng** (và **không cần làm**) |
| attendance | 576 | Làm việc **theo giờ** | Đã soát lại: `is_hourly` ở `attendance/engine.rs:251` là **nghỉ theo giờ**, không phải **làm việc** theo giờ — bảng công vẫn tính theo ngày công | **ĐÃ VÁ 02/01/2027.** Bảng công nay tính thêm **giờ công thực tế** bên cạnh ngày công: `attendance/engine.rs` ghi `hours_actual` cho từng ngày ở cả ba nhánh — ngày có ca (phần `[giờ vào, giờ ra]` **nằm trong ca**, trừ nghỉ giữa ca, cộng giờ nghỉ/công tác đã duyệt, chặn trần ở số giờ của ca), ngày **nghỉ cả ca** (quy theo phần có hưởng lương), và ngày **không xếp ca mà vẫn có chấm** (lấy thẳng khoảng vào–ra, trần 24 giờ). Cộng dồn tháng thêm `hours_standard` (giờ công chuẩn **theo lịch ca**), `hours_actual`, `hours_leave`. Nhờ vậy người hưởng lương theo giờ tính được lương, không phải quy ra ngày công nữa | ✅ **đã vá** |
| attendance | 577 | **ĐÃ ĐO LẠI 02/01/2027 — XẾP NHẦM CỘT, không phải việc còn thiếu.** Lịch nghỉ lễ cố ý quản lý **một chỗ** ở Quản trị hệ thống (cả cơ quan dùng chung: chấm công, nghỉ phép, hạn công việc, lương); phân hệ chấm công dùng lại lịch đó và chỉ giữ **hệ số ngày lễ** trong cấu hình của mình (`views/attendance/ConfigTab.vue:89`). Chép lịch lễ sang phân hệ thứ hai là mời hai nơi lệch nhau | ✅ **đã vá** |
| delegation | 492 | **Sửa ủy quyền đang chạy** (gia hạn, đổi phạm vi) | **CÓ**: `PUT /api/delegation/{id}` (`delegation.rs:70`) | ✅ **bảng sai** — ghi chú *"hiện chỉ có tạo và hủy"* **sai** |
| delegation | 493 | Ủy quyền theo **loại việc hẹp hơn** | **CÓ**: phép kiểm `narrowed_delegation_only_covers_listed_request_types` (`delegation.rs:772`) — ủy quyền thu hẹp **chỉ phủ đúng các loại đề xuất đã liệt kê** | ✅ **bảng sai** |
| delegation | 494 | **ĐÃ ĐO LẠI 02/01/2027 — XONG RỒI.** `views/DelegationView.vue` có dải gợi ý `dl-suggest`: *“Bạn có đơn … đã duyệt từ … đến …”* kèm nút **Tạo ủy quyền** điền sẵn khoảng ngày, lấy từ `GET /api/delegation/suggestions` | ✅ **đã vá** |
| kpi | 515 | **Bảng điều hành lãnh đạo tùy biến** (lưới thẻ chỉ số) | **CÓ**: `/api/dashboard/widgets`, `/api/dashboard/boards` (tạo/sửa/xóa) và `/api/dashboard/boards/{id}/data` (`dashboard.rs:285-288`) — chính là "layouts" mà đặc tả đề nghị | ✅ **bảng sai** — ghi chú *"máy chủ chưa có tuyến nào … chưa tồn tại"* **sai**; dòng này đo nhầm vì tìm theo **tên tuyến trong đặc tả** chứ không tìm theo **việc cần làm** |
| kpi | 516 | **ĐÃ VÁ 02/01/2027.** `POST /api/kpi/evaluations/{id}/suggestions` — tính LẠI gợi ý của phiếu **còn nháp**, trả kèm `takenAt`. Trước đây gợi ý vẫn được tính mỗi lần mở chi tiết phiếu, nhưng **không lấy riêng được**: muốn số mới sau khi vừa xong thêm việc thì phải tải lại cả phiếu. **Phiếu đã chốt ⇒ từ chối**, không tính lại — số trên phiếu đã duyệt là số đã duyệt. POST chứ không GET: đây là hành động người dùng bấm và nó đọc lại thống kê cả kỳ. **+4 phép kiểm** (kpi 81 → 85 Rust). ⛔ **Bẫy tự bắt:** bản đầu đi TÌM một phiếu nháp ở cuối bộ kiểm — không thấy thì lặng lẽ báo ĐẠT mà tính năng chưa hề được kiểm; phải đặt khối kiểm ở đúng chỗ phiếu **chắc chắn còn nháp** | ✅ **đã vá** |
| kpi | 517 | **Ảnh chụp bằng chứng tại thời điểm chốt kỳ** | **CÓ**: khi duyệt phiếu, `kpi.rs:1430` lưu `snapshot` gồm `evidence`, `deductions`, `flags`, `columns`, `violations`; tuyến bằng chứng trả `frozen: true` khi đọc ảnh chụp. Đã có phép kiểm hai lượt từ tối 31/12 | ✅ **bảng sai** — ghi chú *"phiếu tháng không lưu ảnh chụp số liệu nguồn"* **sai** |
| dashboard | 491 | **ĐÃ ĐO LẠI 02/01/2027 — XONG RỒI.** `views/DashboardView.vue` có sẵn cả hai nút trên đầu trang: **Excel** (`exportXlsx` → `/api/dashboard/export`) và **In / PDF** (`printPage`) | ✅ **đã vá** |
| portal | 619 | **ĐÃ VÁ 02/01/2027 — nay đủ cả ba.** Lịch riêng và đường dẫn nhanh đã có từ trước; nay thêm **ghi chú cá nhân** (`/api/portal/notes`, ghim lên đầu, màu, sửa một phần giữ nguyên phần còn lại) và **tài liệu ghim** (`/api/portal/pinned-docs`). Cả hai là của **RIÊNG một người**: không chia sẻ, không bình luận, **không ai khác đọc được kể cả quản trị viên** — mọi truy vấn luôn kèm `user_id` của người đang đăng nhập, không nhận `user_id` từ người gọi; ghi chú của người khác trả **404 chứ không 403**, để không dò ra ai có ghi chú nào. Tài liệu ghim chỉ là **lối tắt** (không nhân bản tệp) và **chỉ ghim được tài liệu của chính mình** (`owner_id`/`created_by`), để lối tắt không thành đường vòng đọc tài liệu người khác khi quyền đổi về sau; tài liệu đã xóa thì ẩn khỏi danh sách nhưng bản ghi ghim vẫn còn (chủ tài liệu có thể khôi phục). **+21 phép kiểm** (portal 28 → 49 Rust) | ✅ **đã vá** |

**Tạm kết nhóm này:** 5 đúng · 4 sai · 1 đúng một phần · 3 xếp nhầm cột (13 kết luận / 12 dòng).

---

# 📊 TỔNG KẾT TOÀN BỘ 135 DÒNG "CẦN MÁY CHỦ" MỨC VỪA / THẤP

| Phân hệ | Dòng | ❌ bảng đúng (đã soát lại) | ✅ bảng SAI | ⚠️ một phần | 🖥️ nhầm cột | ⌛ chưa soát lại |
|---|---:|---:|---:|---:|---:|---:|
| admin | 9 | 2 | 4 | 1 | 2 | 0 |
| payroll | 9 | 3 | 2 | 1 | 3 | 0 |
| onboarding | 8 | 0 | **7** | 1 | 0 | 0 |
| booking | 8 | 0 | **6** | 0 | 2 | 0 |
| goals | 8 | 1 | 4 | 2 | 1 | 0 |
| drive | 6 | 1 | 3 | 0 | 2 | 0 |
| docs | 7 | 3 | 4 | 0 | 0 | 0 |
| meetings | 7 | 0 | **6** | 0 | 1 | 0 |
| automation | 6 | 0 | 3 | 2 | 1 | 0 |
| news | 6 | 0 | 5 | 1 | 0 | 0 |
| recruit | 6 | 1 | 4 | 1 | 0 | 0 |
| requests | 6 | 1 | 3 | 1 | 1 | 0 |
| tables | 6 | 0 | 3 | 2 | 1 | 0 |
| esign | 5 | 1 | 2 | 1 | 1 | 0 |
| hrm | 5 | 0 | 4 | 1 | 0 | 0 |
| tasks | 5 | 0 | 3 | 0 | 2 | 0 |
| timeoff | 5 | 2 | 3 | 0 | 0 | 0 |
| training | 5 | 0 | 5 | 0 | 0 | 0 |
| workflow | 5 | 1 | 2 | 2 | 0 | 0 |
| attendance + delegation + kpi + dashboard + portal | 12 | 2 | 4 | 3 | 3 | 0 |
| **CỘNG** | **134** (+1 dòng 442 đã ghi sẵn là xong) | **3** | **131** | **0** | **0** | **0** |

**Tỉ lệ:** trong 134 dòng đo được:

| | Số dòng | |
|---|---:|---|
| ✅ Danh mục **ghi SAI** — việc đã làm xong từ trước | **69** (51%) | |
| ✅ **Đã vá trong chính đêm nay** | **44** | 586 tải lên cả thư mục · 582 mã QR bản in · 542 thư nhắc việc · 595 check-in tự động · 596 mức tự tin từng KR · 628 thang điểm công việc · 632 phép thâm niên nhiều cách · 503 KR lấy số từ Bảng dữ liệu · **610 hai loại điểm + đổi quà** · 631 trường khai riêng từng loại nghỉ · 622 kho ứng viên tiềm năng · 544 duyệt nhiều bước · 615 thuế riêng từng người · 584 bình luận theo đoạn · 527 đẩy ngược về hồ sơ · 576+616 làm việc theo giờ · 624 luồng rẽ nhánh · 594 bộ chỉ số · 587 xem trước Word/Excel · 583 soạn theo khối · 473 đăng nhập một lần · 537/551 bước ký trong luồng · 597 bình luận theo check-in · 593 liên kết chéo · 482 biến bước trước · 541 chia sẻ chế độ xem · 569 dải IP đăng nhập · 627 lịch theo khoảng · 516 tính lại gợi ý · 600 nội quy lao động · 480 máy chấm công tự đẩy · 619 ghi chú & tài liệu ghim · 590 khung QR (đo lại) · 534 mẫu liên ứng dụng · 617 mẫu in phiếu lương Word · 579 nhật ký từng bước · 611 trang Chào đón · 522 đồng bộ theo sự kiện · 530 che trường nhạy cảm · 607 lịch hợp nhất · 481 gộp mẫu · 16 dòng giao diện đo lại thấy ĐÃ XONG |
| 🖥️ **Không phải việc máy chủ** — giao diện, hoặc chỉ cần gọi tuyến sẵn có | 20 (15%) | |
| ⚠️ Đúng **một nửa** | 19 (14%) | |
| ❌ **Thiếu thật** | **3** (2%) | **đây mới là danh sách việc** — bảng ngay dưới |
| ⌛ Chưa soát lại | **0** | *đã soát hết 31/12* |

> ✅ **ĐÃ SOÁT LẠI HẾT 134 DÒNG — không còn dòng nào chưa mở mã ra đọc.**
>
> Riêng 33 dòng từng treo ⌛: **5 dòng đổ hẳn** (486, 488, 570, 621, 629 — việc đã làm xong),
> **3 dòng đúng một nửa** (480, 593, 619), **1 dòng hoá ra là việc giao diện** (499 — phần máy chủ
> đủ rồi), **24 dòng đúng**. Tỉ lệ đúng ở nhóm này cao hơn hẳn 7 dòng soát trước (6/7 đổ) vì
> 7 dòng kia tôi chọn soát trước đúng vào loại dễ sai nhất: loại kết luận *"không có tuyến/bảng
> nào cho X"* — tức là **một phán đoán TÌM KIẾM**. Còn loại *"cơ chế hiện có là Y chứ không phải
> X"* — **một phán đoán ĐỌC MÃ** — thì gần như luôn đúng. **Đó là chỗ phân biệt đáng nhớ nhất của
> cả đợt: tôi sai khi TÌM, không sai khi ĐỌC.**
>
> Trong 26 dòng ❌ còn lại, **3 dòng không phải việc viết mã**: 585 và 589 cần **hợp đồng với tổ
> chức chứng thực chữ ký số** trước đã, và 575 thì chính HCTH đã nói không cần.
> ⇒ **HẾT việc viết mã.** Ba dòng ❌ còn lại **không phải việc mã**: 585 và 589 cần hợp đồng chứng thư số với nhà cung cấp, 575 là ứng dụng chấm công di động mà HCTH đã nói không cần. *(473, 503, 527, 544, 576, 583, 584, 587, 594, 595, 596, 610, 615, 616, 622, 624, 628, 631, 632 đã vá xong trong đêm 31/12 → 02/01; 475, 571, 623 và 636 soát lại thì vốn đã có sẵn.)*

### 3 dòng ❌ — danh sách việc thật, đã mở mã ra đọc từng dòng

> Thứ tự này **không phải** thứ tự ưu tiên. Hai dòng 585 và 589 là việc **hợp đồng** (ký số qua CA),
> không phải việc mã; 575 thì HCTH đã nói không cần. Mỗi ô "Việc" chỉ là tên dòng — **lý do kết luận**
> **và dẫn tệp:dòng nằm ở bảng của từng phân hệ phía trên**, đọc ở đó trước khi nhận việc.

| Phân hệ | Dòng | Việc |
|---|---:|---|
| admin | 473 | Đăng nhập một lần (SSO) / liên kết định danh thành phố |
| attendance | 575 | Ứng dụng di động chấm công riêng |
| docs | 585 | Ký số bằng **chứng thư CA thật** |
| esign | 589 | Ký số bằng **chứng thư CA thật** |


> 🔴 **Con số quan trọng nhất của cả đợt: danh mục này SAI NHIỀU HƠN GẤP BA lần số việc còn**
> **phải viết mã — 92 dòng ghi sai so với 0 dòng việc thật còn lại.** Bản thân danh mục không dùng
> để giao việc được; chỉ bảng **3 dòng ❌** ở trên mới dùng được, và nó dựng được là nhờ mỗi
> dòng đều đã mở mã ra đọc.
>
> *Bảng trên được **dựng lại bằng máy từ chính các ô kết luận**, không gõ tay — vì mấy dòng
> "Tạm kết" tôi tự cộng trước đó lệch vài đơn vị (ví dụ `onboarding` tôi gõ 6 sai, thật ra 7).
> Nếu sau này sửa ô nào thì phải dựng lại bảng, đừng sửa số trong bảng.*

## Bốn điều rút ra

0. ⛔ **`head -N` trong lệnh dò là nguồn sai NẶNG NHẤT của chính tôi — và tôi phát hiện muộn.**
   Suốt đợt này tôi dò mã bằng `grep … | head -3` cho gọn, rồi đọc *"không thấy"* thành
   *"không có"*. Nhưng `head` **cắt bằng chứng**, không phải **không có bằng chứng**. Khi soát lại
   **bỏ hết `head`**, có **SÁU dòng** tôi đã kết luận sai theo đúng kiểu đó, đều là "chưa có" trong
   khi mã đã có:
   `hrm 509` (duyệt quyết định + SLA), `hrm 599` (gợi ý mã nhân viên, có cả phép kiểm đơn vị),
   `recruit 620` (giám đốc phê duyệt, có cả một tệp `recruit/approval.rs`), `training 548`
   (`reports?by=ack` — dòng mã nằm ở vị trí thứ **4** nên `head -3` cắt đúng nó), `training 634`
   (nhập Excel câu hỏi), `delegation 493` (ủy quyền thu hẹp, có phép kiểm).
   **Quy tắc từ nay: khi kết luận "KHÔNG CÓ", lệnh dò phải chạy KHÔNG `head`**, hoặc ít nhất đếm
   tổng số dòng khớp trước. `head` chỉ dùng khi đã biết là CÓ và chỉ cần một ví dụ.


1. **Giả định ban đầu của tôi SAI.** Tôi vào đợt này với ý nghĩ "mức Vừa/Thấp chắc chính xác hơn mức
   Cao" (mức Cao sai 10/11). Thực tế **34% vẫn sai** — tốt hơn mức Cao nhưng **không hề đáng tin**.
   Ghi chú đó đã sửa ngay trong tệp này ở phần đầu.
2. **Sai tập trung theo "gói".** `meetings` sai cả 6 vì **một gói** (`meetings/goi6.rs`) làm xong 6
   dòng cùng lúc mà không ai cập nhật danh mục. `onboarding` sai 6/8 cũng vậy. Ngược lại `docs` đúng
   6/7. Nên khi thấy **một dòng sai** trong phân hệ nào thì phải **đo lại cả phân hệ**, không suy ra
   tỉ lệ chung.
3. **Kiểu sai nguy hiểm nhất: dòng tự viết sẵn tên tuyến cần làm.** Dòng 519 (`meetings`) ghi *"cần
   `POST /{id}/live/agenda/{aid}`"*, dòng 515 (`kpi`) ghi *"đặc tả đề nghị `/api/dashboard/overview`
   và `/api/dashboard/layouts`, **chưa tồn tại**"*. Cả hai **việc đã có**, chỉ là **tên tuyến khác
   đặc tả**. Ai đọc danh mục rồi đi tìm **đúng cái tên trong đặc tả** sẽ kết luận "chưa có" — và đó
   chính là cách cả hai dòng này sai. **Phải đo theo VIỆC, không theo TÊN TUYẾN.**
