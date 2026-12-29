# Đối chiếu Chấm công (Base Checkin · Timesheet · Timeoff) ↔ CloneBase `attendance` + `timeoff`

Đo 29/12/2026. Đo **ba phân hệ Base cùng một phiên** vì cả ba ánh xạ vào đúng **hai** phân hệ của ta;
tách ra thì kết luận lệch nhau. Nguồn, đọc theo thứ tự: **(1)** 76 bài hướng dẫn sử dụng
(`references/modules/base-checkin.md` 23 bài · `base-timesheet.md` 21 bài · `base-timeoff.md` 32 bài,
skill `base-assistant`, nguồn help.base.vn) — **(2)** API công khai Checkin
`documenter.getpostman.com/view/8031761/TW6upp88` và Timeoff `.../view/1345096/UyrHftXj`. Mã CloneBase
đọc **khai báo đầy đủ** (`CREATE TABLE`, hằng danh sách, `SEED_TYPES`, bảng route), **không** đếm bằng grep.

---

## 1. API công khai — hở gần như không có gì

### Base Checkin — 4 endpoint, và cả 4 đều là *đường ống cho máy chấm công*

Gốc `https://checkin.base.vn/`, tất cả **POST**, thân `urlencoded`.

| Endpoint | Việc |
|---|---|
| `v1/cloud/realtime` | Đẩy **một** log chấm công vừa phát sinh (`client_token`, `user_code`, `ts`, `code_type`) |
| `v1/cloud/checkin_codes` | Lấy danh sách **mã chấm công** của nhân sự theo client |
| `v1/cloud/mass_sync` | Đẩy **lô lớn** log: `logs=[{"user_code":…, "dates":[{"date":…, "logs":[{"id","deviceUserId","time","ip"}]}]}]` |
| `extapi/v1/getlogs` | **Đọc** log theo khoảng `start_date`–`end_date` (timestamp) |

Ba đường đầu xác thực bằng **`client_token`** — token của *một thiết bị chấm công* tạo trong Base HRM,
không phải token người dùng. Đường cuối dùng `access_token` tạo ở `account.base.vn/tokens`.

### Base Timeoff — 4 endpoint, **chỉ đọc**

Gốc `https://timeoff.{{domain}}/extapi/v1/`, tất cả **POST**, thân `urlencoded`, `access_token`.

| Endpoint | Việc |
|---|---|
| `timeoff/list` | Liệt kê đơn: lọc `users` (username), `page`, `s` (trạng thái), `q`, `start_date_from/to`, `end_date_from/to` (dd/mm/yyyy) |
| `timeoff/get` | Chi tiết đơn theo `id` |
| `group/list` | Liệt kê **nhóm đề xuất**, 20 mục/trang |
| `group/get` | Chi tiết nhóm theo `id` |

### Base Timesheet — **KHÔNG có API công khai nào**

Bảng liên kết ở [API-CONG-KHAI-CUA-BASE.md](API-CONG-KHAI-CUA-BASE.md) liệt kê 23 sản phẩm;
**Timesheet không có trong đó**, trong khi Schedule, Overtime, Payroll thì có. Toàn bộ mục 2 về bảng
công dưới đây lấy từ **21 bài hướng dẫn**, không có một dòng nào từ API.

### GIỚI HẠN — đọc trước khi kết luận bất cứ điều gì

- **Không một endpoint nào tạo, sửa, duyệt hay hủy đơn nghỉ phép.** Chỉ `list` và `get`.
- **Không hở**: ca làm việc, lịch làm việc, bảng công, công thức tính công, quỹ phép, phép thâm niên,
  nghỉ bù, người duyệt, trường tùy chỉnh, mẫu in, ngày lễ, phân ca, làm thêm giờ.
- Mọi "Example Response" đều ghi *"No response body"* — **tài liệu không cho biết hình dạng dữ liệu
  trả về**.
- Thứ duy nhất API nói rõ hơn tài liệu: **tập trạng thái đơn của Base có 8 giá trị** —
  `pending, approved, rejected, canceled, confirmed, unconfirmed, overdue, warning`
  (tham số `s` của `timeoff/list`). Hai giá trị `confirmed`/`unconfirmed` là bằng chứng API xác nhận
  vai trò **"người xác nhận"** tách khỏi "người duyệt"; `overdue`/`warning` xác nhận **SLA** là trạng
  thái thật chứ không phải nhãn giao diện.
- Checkin API cũng nói rõ một điều: Base định danh người chấm công bằng **`user_code` / `checkin_code`
  theo từng văn phòng**, không phải bằng id người dùng (`code_type=checkin_code`).

→ Đúng bài học `KET-LUAN-BASE-LA-CAI-KHUON.md`: **API mỏng không có nghĩa sản phẩm mỏng.** Riêng cụm
này API còn mỏng hơn Goal: 8 endpoint cho 76 bài hướng dẫn.

---

## 2. Base có gì (nguồn: 76 bài hướng dẫn + 8 endpoint)

### 2.1 Việc chấm công của Base nằm ở **SÁU app**, không phải ba

Bài *"Base Timeoff: Cách hệ thống trừ ngày phép theo từng loại lịch làm việc"* ghi thẳng **3 loại lịch
làm việc** và mỗi loại ở một app khác nhau:

| Loại lịch | App giữ ca | Công thức trừ phép theo ca |
|---|---|---|
| **Cố định** (Fixed) | **Timesheet** | `PTO = Tổng số ca timeoff đăng ký / Số ca mỗi ngày` |
| **Linh động** (Dynamic) | **Schedule** | `PTO = Tổng công chuẩn các ca timeoff / Công chuẩn mỗi ngày` |
| **Theo giờ** (Hourly) | **Hourly** | `PTO = Tổng số giờ đăng ký / Số giờ làm việc mỗi ngày` |

Cộng thêm **Checkin** (thu log), **Overtime** (làm thêm giờ — có API riêng trong bảng liên kết),
**Payroll** (lương), và **HRM** giữ *lịch làm việc*, *mã chấm công*, *client chấm công*, *ngày nghỉ lễ*,
*chính sách nghỉ phép*. Tức **một nghiệp vụ, bảy app**.

### 2.2 Checkin — hình thức chấm công, phần "khuôn" nằm ở client

Mỗi **văn phòng** trong HRM có nhiều **client chấm công**, mỗi client một loại (bài *"Hướng dẫn thiết
lập hình thức Tự đề xuất chấm công"* + *"Các lỗi thường gặp khi Checkin Mobile"*):

- **Máy chấm công** — qua **Base Checkin Client** (app Windows riêng), nối TCP/UDP tới máy, thường cổng
  **4370**, chọn phiên bản Access Directly / ZK / Bio / HIK; quy trình *Đồng bộ từ thiết bị* → *Đồng bộ
  lên HRM*. Bảy bài FAQ chỉ về lỗi kết nối Ping/Telnet, sync thiếu log, chọn sai TCP/UDP, method
  `Pyatt` khi mã chấm công hơn 5 chữ số.
- **Mobile** — GPS (có **bán kính** văn phòng, lỗi *"Khoảng cách không hợp lệ"*), **Wifi** (khớp
  **Router MAC addresses** + **dải IP**), ảnh chụp (upload quá 10s thì *"Checkin quá hạn"*), xác minh
  **reCAPTCHA v3** mỗi lần chấm.
- **Face Matching** — so khớp khuôn mặt với ảnh đã đăng ký; bật ở HRM (*Use Face matching when
  checkin*), đăng ký ảnh ở **Base Checkin → Faces**, có công tắc *Permission for Face Data* cho phép
  người dùng tự đăng ký.
- **Sinh trắc học thiết bị** — Face ID (iOS) / Touch ID (Android) trước khi chấm (*Use mobile biometric
  to verify*).
- **Tự đề xuất chấm công (self-claim)** — client loại riêng, có *Yêu cầu xác nhận lại dữ liệu checkin*,
  danh sách người xác nhận, **luồng duyệt** (lần lượt / chỉ cần 1 người), **thời hạn duyệt (giờ)**,
  *chỉ chấp nhận checkin đối với một số lịch làm việc được chọn*, và **giới hạn số đề xuất mỗi tháng**
  (Tùy chỉnh → Chu kỳ → Giới hạn chấm công).

Thêm: **tạo hộ log chấm công** (tối đa 100 user/lần, bắt buộc cùng văn phòng, có profile HRM, đã gắn
lịch làm việc) · **nhập Excel** log (xác định bằng *mã nhân viên* hoặc *mã chấm công*, chọn *Bỏ qua dữ
liệu đã có* / *Ghi đè dữ liệu đã có*) · **duyệt hàng loạt** đề xuất · **3 mức phân quyền xem dữ liệu
chấm công loại trừ nhau** (tất cả / theo quản lý trực tiếp HRM / theo quản lý văn phòng HRM).

Hai giới hạn Base tự khai: **không sửa được log do thiết bị ghi** (chỉ sửa log mình tự bổ sung, hoặc
xóa toàn bộ log đồng bộ từ máy); **chỉ hỗ trợ múi giờ GMT+7**, nhân sự ở nước ngoài phải đổi máy về
GMT+7 mới chấm được.

### 2.3 Timesheet — cái khuôn thật sự: **công thức tính công tự viết**

Bài *"Cách thiết lập công thức lên Timesheet"*: Tùy chỉnh → Workdays → *Tùy chỉnh công thức*, với
**biến chính** (`shift_point` số công của ca, `day_point` số công của ngày, `deducation` khoảng khấu
trừ, `is_late` đi trễ), **nút thêm biến phụ**, **vùng công thức trung gian**, **biến hệ thống**
(`checkin`, `checkout`, `shift_from`, `shift_to`), và vùng công thức cuối. Hàm kiểu Excel: `IF`, `AND`.
Ví dụ của chính Base:

```
khấu trừ    : IF(AND(checkin > shift_from; checkin <= shift_from + 15*60); 1; 0)
nửa công    : IF(AND((checkin - shift_from) >= 15*60; (checkin - shift_from) < 60*60; checkout_dung_gio); 0,5; 0)
số công ca  : IF(AND(checkin < shift_from + 15*60; checkout_dung_gio); 1; nua_cong)
```

Tức **chính sách đi muộn – khấu trừ – nửa công là do khách viết**, không phải Base quy định.

**Shift Policy** (FAQ *"Ý nghĩa của Shift Policies là gì?"*): mỗi ca khai *khoảng thời gian một log
được ghi nhận là checkin* (sớm nhất / muộn nhất / thời điểm tính là checkin), tương tự cho checkout, có
phải **ca vắt ngày** không, và **số công tiêu chuẩn của ca**. Cấu trúc: *một lịch làm việc gồm các
ngày, mỗi ngày một số lượng ca nhất định*; số công dựng từ `shift_point` → `day_point` → tổng tháng.

**Ca**: thêm/bớt ca cho từng ngày của lịch, mỗi ca có *Standard shift point*, giờ bắt đầu/kết thúc,
**Loại ca** (Ca thường / **Nghỉ có lương** / **Nghỉ không lương**), cờ *cross-day (over-night)*.
**Ca bổ sung**: chỉ áp cho một số nhân sự được tag (*Assigners*), có cờ **Bắt buộc đi làm** (tính vào
công chuẩn; không đi thì thiếu công), ca qua đêm điền giờ +24 (22:00–29:00), và **người được phân ca bổ
sung không tạo được đơn Timeoff cho ca đó**.

**Chu kỳ và bảng công**: *Period Start Date* + *Start from (This month / Prev month)* cho phép chu kỳ
công **không trùng tháng dương lịch**; một chu kỳ chứa **nhiều bảng công**, mỗi bảng ứng một lịch làm
việc; có **bảng công multiple Timesheet** (nhiều lịch trong một bảng). Mỗi bảng công đi **4 bước**:

1. *Chỉnh sửa thời gian chấm công* — thêm/xóa log, nhập Excel (2 mẫu: *thời gian chấm công* theo mã
   nhân sự, và *từ máy chấm công* theo mã chấm công), xuất log.
2. *Chỉnh sửa lịch làm việc* — **đồng bộ ngày nghỉ lễ từ HRM**, tải lại lịch, thêm ca / ca bổ sung.
3. *Áp dụng công thức excel* — hệ thống chạy công thức của lịch.
4. *Chỉnh sửa số công* — sửa tay, **nhập số công của ca từ Excel** (cú pháp `1;1`, `;1`, `1;` cho từng
   ca trong ngày, có *Ghi đè giá trị cũ*), xuất, **gửi bảng công cho nhân sự**, *Khóa dữ liệu*, *Done*.

Cảnh báo của chính Base: **chuyển từ bước 3 sang bước 4 là tính lại toàn bộ và ghi đè dữ liệu sửa tay ở
bước 4**. Mở khóa: bảng *Done* chỉ **Owner** mở được; bảng *Khóa dữ liệu* thì Owner và App Admin
Timesheet. **Xóa chu kỳ = xóa mọi bảng công và dữ liệu đã sửa tay, không hoàn tác được.**

**Gửi bảng công qua email** với mẫu tự thiết kế, biến hệ thống: `${employee_name}`, `${sum_point}`,
`${stand_point}`, `${sum_late}`, `${sum_minute_late}`, `${sum_early}`, `${sum_minute_early}`,
`${sum_deduction}`, `${sum_timeoff}`, `${sum_Holiday}`, `${cycle_start_date_month}`,
`${cycle_end_date_month}`, `${cycle_end_date_year}` — cộng **biến tự tạo theo ca và theo ngày**.

**Xuất Excel 4 mẫu**: dữ liệu chấm công (2 log sớm/muộn nhất mỗi ngày, kèm đơn nghỉ phép) · dữ liệu
chấm công vào ra (toàn bộ log) · bảng chấm công (công từng ngày, tổng công, số lần + số phút đi muộn /
về sớm, khấu trừ, các loại nghỉ phép, **các biến phụ**) · ca bổ sung. Thêm *xuất bảng công theo nhân
sự* — mỗi nhân sự một file.

**Owner Timesheet**: quản lý riêng **từng lịch làm việc**, tính và sửa công cho nhân sự trong lịch mình
quản; chỉ Admin Timesheet và Owner mới tạo chu kỳ và tính bảng công multiple.

### 2.4 Timeoff — cái khuôn: **nhóm đề xuất** tự dựng

Bài *"Cách tạo nhóm đề xuất nghỉ phép/ vắng mặt"* — nhóm là đơn vị cấu hình, mỗi nhóm có:

- **Loại phép**: 1 trong **9** — *Nghỉ phép năm · Nghỉ cá nhân · Đi công tác · Làm việc ngoài văn phòng
  · Nghỉ không lương · Các loại khác · Làm việc ngoài văn phòng theo giờ · Nghỉ phép năm theo giờ ·
  Nghỉ không lương theo giờ*.
- **Quy trình phê duyệt**: *Duyệt đồng thời* / *Duyệt lần lượt* / *Chỉ cần 1 người duyệt*.
- **Ưu tiên sử dụng quỹ ngày nghỉ**: *Quỹ nghỉ phép* → trừ theo thứ tự **Phép tồn → Phép thâm niên →
  Phép trong năm → Nghỉ bù**; *Quỹ nghỉ bù* → **Phép bù → Phép tồn → Phép thâm niên → Phép trong năm**.
  Hủy đơn thì **trả bù vào Phép tồn**.
- **SLA** xử lý, **SLA để xác nhận**; **Bắt buộc theo khoảng thời hạn** (bắt buộc / cảnh báo);
  **Khoảng số ngày giới hạn** (số dương = phải nộp trước N ngày, **số âm = được nộp sau tối đa N ngày**);
  **Giới hạn số ngày nghỉ** một đơn (tối đa 30 ngày theo ca, 15 ngày liên tiếp với mẫu theo giờ);
  **Giới hạn số đề xuất được duyệt / được tạo mỗi tháng**.
- **Có hiệu lực với** (nhóm trên Base Account) · **Người theo dõi mặc định** · *Cho phép quản lý và
  người phân ca lịch làm việc tạo đề xuất hộ* · *Cho phép duyệt/xác nhận hàng loạt* · *Cho phép ủy
  quyền duyệt* · **Nhân bản nhóm** (giữ hay bỏ trường tùy chỉnh và mẫu in).

**Bốn loại người duyệt** dựng được trong một nhóm, xếp thứ tự tùy ý:

1. **Quản lý trực tiếp** — có công tắc *chỉ cho phép chọn QLTT đã thiết lập trong Base Account*.
2. **Người duyệt cố định** — tag username, chuyển lên/xuống.
3. **Người duyệt linh động** — *Tên khối người duyệt*, *chỉ cho phép chọn trong danh sách đã thiết lập*
   (Có/Không), *bắt buộc gửi đến khối này* (Có/Không).
4. **Người duyệt theo điều kiện** — rẽ nhánh theo **người tạo**, **nhóm của người tạo**, **trường tùy
   chỉnh** (Number, Dropdown, Ngày), hoặc **nhóm điều kiện chứa công thức điền tay**; chọn *người duyệt
   ở tất cả điều kiện thỏa mãn* hay *ở điều kiện thỏa mãn xuất hiện đầu tiên*.

Cộng **người xác nhận** (riêng đơn theo giờ: kiểm dữ liệu chấm công có khớp đơn không, có tùy chọn *chỉ
cho phép xác nhận nếu chưa qua giờ kết thúc cuối cùng*) và **chuyển tiếp** (*Đồng ý và chuyển tiếp* =
mình duyệt rồi người kia duyệt; *chỉ chuyển tiếp* = người kia duyệt trước rồi đến mình).

**Trường dữ liệu tùy chỉnh** trong nhóm — **10 loại**: Văn bản · Số nguyên · Số thập phân · Văn bản
nhiều dòng · Lựa chọn chọn một · Ngày · Ngày và giờ · Tệp tin · Tiêu đề · **Bảng** (định nghĩa cột: tên
cột, loại, độ rộng, các lựa chọn, bắt buộc).

**Mẫu in .docx** với **51 biến hệ thống** khai danh sách đầy đủ trong bài *"Hướng dẫn thiết lập mẫu
in"*, gồm `${timeoffs}`, `${timeoffs.total.work.days}`, `${timeoffs.total.actual.days}`,
`${approval_name_1}`, `${approval_note_textarea_1}`, `${approvals_name_username_title_datetime_note}`…;
trường dạng bảng in theo tọa độ `${inputkey-2-1}` hoặc tự động nhiều dòng
`${column.<inputkey>.<index>}`.

**Ủy quyền duyệt**: loại *Tạm thời* (có ngày bắt đầu + kết thúc) hoặc *Vô thời hạn*; một người duyệt
chỉ ủy quyền cho **một** người và một người chỉ nhận ủy quyền từ **một** người trên mỗi nhóm; **kết quả
duyệt vẫn ghi danh nghĩa người ủy quyền**; người được ủy quyền tự thành người theo dõi và **không bỏ
theo dõi được**; ủy quyền ở Account **ghi đè** ủy quyền ở Timeoff.

**Nghỉ theo giờ**: *Ca trong ngày* (tối đa 24h) và *Ca qua đêm* (tối đa 48h), ca qua đêm còn chọn *là
ca đêm trong ngày* hay *ca đêm vắt qua hôm sau*.

**Khóa duyệt**: Cài đặt → *Nhắc nhở phê duyệt đề xuất* (theo khoảng ngày nghỉ) rồi *Khóa phê duyệt đề
xuất* — chọn **khoảng ngày xin nghỉ** và thời điểm áp dụng; đơn trong khoảng đó **không duyệt cũng
không hủy được**.

**Màn Tổng quan**: lưới nhân sự × ngày trong tháng, **5 màu trạng thái** (chờ duyệt / đã phê duyệt / đã
xác nhận / đã từ chối / đã hủy), mỗi ô hiện tối đa 2 ca, lọc theo nhóm timeoff / nhân sự / lịch làm
việc, và **tạo hộ ngay trên lưới**. **Tạo hộ hàng loạt**: tag tối đa **100 người/lần** hoặc chọn theo
nhóm Account, có *Duyệt đề xuất tự động* khi người tạo hộ là người duyệt đầu tiên, và hệ thống **chỉ
gợi ý khung giờ/ca chung của những người được chọn**.

**Xóa / hủy**: xóa chỉ khi **chưa ai duyệt** và chỉ **người tạo**; hủy chỉ khi **đã duyệt hoàn toàn** và
chỉ **Owner / App Admin** (đơn theo giờ thêm *người xác nhận*); đơn bị từ chối không xóa cũng không hủy;
đơn duyệt dở phải duyệt xong mới hủy được (*"The timeoff is locked from cancel"*). Sửa đơn: chỉ khi chưa
ai duyệt, và **không sửa được Nhóm, Loại đề xuất, Người duyệt**.

Thêm: **đồng bộ từng đơn sang Google Calendar** (mỗi ca nghỉ = một sự kiện + một email), và Base tự ghi
*"chưa chặn gửi email nhiều lần trên 1 timeoff"*.

### 2.5 Ràng buộc chéo mà Base tự khai

- Một ca làm việc **chỉ được chấp thuận một đơn timeoff** (lỗi *trùng ca đã duyệt*).
- Nhân sự **phải có ca trong ngày xin nghỉ** mới tạo được đơn (lỗi *"Ca xin nghỉ là ca bắt buộc"*).
- `Standard points per day = 0` (lịch Dynamic) hoặc `Working hours per day = 0` (lịch Hourly) thì
  **chặn tạo, duyệt, sửa sau duyệt** (*Invalid standard points per day* / *Invalid working hours per
  day*).
- Đơn đã duyệt mà quản lý sửa lại ca thì đơn **mất tác dụng tính công** — phải hủy và tạo lại, hoặc xóa
  ca rồi tạo lại y cũ và chạy lại bảng công.
- **Ca qua đêm**: Base ghi thẳng *"hệ thống chưa hỗ trợ tạo đơn timeoff xin nghỉ đối với ca qua đêm"*
  (lỗi *Shift … is too short*) — mâu thuẫn với mục nghỉ theo giờ ở trên; đây là **giới hạn thật Base tự
  nhận**.
- Chuỗi tính công: Timeoff → (Timesheet / Schedule / Hourly) → **phải bấm Lưu lại ở bước 3 mới chuyển
  dữ liệu sang Payroll** → vào Payroll *Cập nhật lại hệ thống*.

---

## 3. CloneBase có gì

### 3.1 `attendance` — Chấm công – Phân ca

Schema: [0018_attendance.sql](../../crates/platform-core/migrations/0018_attendance.sql) — **20 bảng**
tiền tố `att_`:
`att_shifts` ([:5](../../crates/platform-core/migrations/0018_attendance.sql#L5)) ·
`att_groups` ([:16](../../crates/platform-core/migrations/0018_attendance.sql#L16)) ·
`att_group_members` ([:20](../../crates/platform-core/migrations/0018_attendance.sql#L20)) ·
`att_schedules` ([:25](../../crates/platform-core/migrations/0018_attendance.sql#L25)) ·
`att_punches` ([:34](../../crates/platform-core/migrations/0018_attendance.sql#L34)) ·
`att_imports` ([:44](../../crates/platform-core/migrations/0018_attendance.sql#L44)) ·
`att_corrections` ([:48](../../crates/platform-core/migrations/0018_attendance.sql#L48)) ·
`att_overtime` ([:58](../../crates/platform-core/migrations/0018_attendance.sql#L58)) ·
`att_swaps` ([:70](../../crates/platform-core/migrations/0018_attendance.sql#L70)) ·
`att_timesheets` ([:78](../../crates/platform-core/migrations/0018_attendance.sql#L78)) ·
`att_history` ([:87](../../crates/platform-core/migrations/0018_attendance.sql#L87)) ·
`att_locations` ([:92](../../crates/platform-core/migrations/0018_attendance.sql#L92)) ·
`att_punch_policies` ([:96](../../crates/platform-core/migrations/0018_attendance.sql#L96)) ·
`att_open_shifts` ([:101](../../crates/platform-core/migrations/0018_attendance.sql#L101)) ·
`att_open_claims` ([:106](../../crates/platform-core/migrations/0018_attendance.sql#L106)) ·
`att_unavailability` ([:110](../../crates/platform-core/migrations/0018_attendance.sql#L110)) ·
`att_schedule_locks` ([:114](../../crates/platform-core/migrations/0018_attendance.sql#L114)) ·
`att_confirmations` ([:118](../../crates/platform-core/migrations/0018_attendance.sql#L118)) ·
`att_confirm_reminders` ([:122](../../crates/platform-core/migrations/0018_attendance.sql#L122)) ·
`att_sheet_approvals` ([:123](../../crates/platform-core/migrations/0018_attendance.sql#L123)).
Ngày lễ dùng chung bảng `holidays` với cột `part` (full/morning/afternoon) và `kind`
(**holiday / makeup** — ngày làm bù)
([0033_holidays.sql:19](../../crates/platform-core/migrations/0033_holidays.sql#L19)).

**Danh mục khai báo** ([svc.rs:18–53](../../crates/platform-web/src/attendance/svc.rs#L18)):

- **Trạng thái đề xuất**: `pending · approved · rejected · cancelled` — **4**
  ([:18](../../crates/platform-web/src/attendance/svc.rs#L18)).
- **Lý do bổ sung chấm công**: `forgot` Quên chấm công · `wrong` Chấm công sai giờ / máy lỗi ·
  `business` Đi công tác, làm việc ngoài cơ quan · `other` — **4**
  ([:19](../../crates/platform-web/src/attendance/svc.rs#L19)).
- **Trạng thái một ngày công**: **14** giá trị — `off · holiday · extra · leave · business ·
  leave_business · future · ongoing · absent · incomplete · present · late · early · late_early`
  ([:25](../../crates/platform-web/src/attendance/svc.rs#L25)).
- **Cách giới hạn nơi chấm công**: `ip` · `gps` · `ip_or_gps` · `ip_and_gps` · `none` — **5**
  ([:30](../../crates/platform-web/src/attendance/svc.rs#L30)).
- **Hình thức bù làm thêm giờ**: `pay` Trả tiền · `comp` Nghỉ bù · `both` Cả hai · `choice` Người lao
  động chọn — **4** ([:37](../../crates/platform-web/src/attendance/svc.rs#L37)).
- **Cấp duyệt bảng công**: `preparer` Người lập bảng · `dept_head` Trưởng phòng · `hcth` Phòng HC-TH ·
  `director` Giám đốc — **4** ([:43](../../crates/platform-web/src/attendance/svc.rs#L43)).
- **Ký hiệu bảng công**: 9 nhãn trạng thái ([:49](../../crates/platform-web/src/attendance/svc.rs#L49))
  + bảng ký hiệu mặc định `x · x/2 · L · V · T · NN · CT · P · …` kèm **ký hiệu theo loại nghỉ**
  (`PN→P, OM→Ô, TS→TS, KL→K, CT→CT, NB→NB, VR→R, HT→H`) và **thứ tự ưu tiên 15 mức** khi một ngày có
  nhiều thứ chồng nhau ([symbol_defaults, :60](../../crates/platform-web/src/attendance/svc.rs#L60)).

**26 khóa thiết lập** `attendance.*` ([setting_defaults, svc.rs:69](../../crates/platform-web/src/attendance/svc.rs#L69)),
đáng chú ý: `ot_rate_normal 150 / ot_rate_weekend 200 / ot_rate_holiday 300` (đúng BLLĐ Điều 98),
`ot_night_bonus 30`, `ot_night_day_extra 20`, `night_start 22:00`–`night_end 06:00`,
`ot_day_limit 12 / ot_month_limit 40 / ot_year_limit 200`, `correction_month_limit 3`,
`punch_dedupe_seconds 60`, `window_before 180` / `window_after 360` (phút nhận log quanh ca),
`gps_max_accuracy 100`, `leave_excuses_whole_day`.

**6 ca gieo sẵn** ([attendance.rs:86](../../crates/platform-web/src/attendance.rs#L86)): `HC` hành chính
07:30–17:00 nghỉ trưa 11:30–13:00 (1 công) · `HCS` / `HCC` nửa ngày (0,5 công) · `BVN` bảo vệ ngày
06:00–18:00 · `BVD` bảo vệ đêm 18:00–06:00 · `BV24` trực 24 giờ (**2 công**) — kèm trích dẫn Nội quy
QĐ 14/QĐ-BQLDA-HCTH Điều 3. `seed_data` còn **tự dựng nhóm "Tổ Bảo vệ (lịch trực 24/24)"** từ nhân sự
`support_kind = 'guard'` ([:107](../../crates/platform-web/src/attendance.rs#L107)).

**Động cơ tính công** ([engine.rs](../../crates/platform-web/src/attendance/engine.rs)):
`shift_geometry` ([:136](../../crates/platform-web/src/attendance/engine.rs#L136)) dựng hình học ca có
**ca vắt ngày** (`end <= start` thì `+86400`) và trừ giờ nghỉ giữa ca ·
`assign_punches` ([:201](../../crates/platform-web/src/attendance/engine.rs#L201)) **ghép từng lần chấm
vào ca gần nhất** theo `kind` in/out và cửa sổ trước/sau ·
`evaluate_day` ([:257](../../crates/platform-web/src/attendance/engine.rs#L257)) chia ngày thành **hai
nửa am/pm theo đúng tỷ lệ giờ thật** (`am_frac` = giờ sáng / tổng giờ, không phải 0,5 cứng), phủ nghỉ
phép theo buổi hoặc **theo giờ** (cắt giao với giờ ca, trừ giờ nghỉ trưa), suy ra `expected_start` /
`expected_end` đã dịch theo phần đã nghỉ, rồi tính muộn/sớm có **ân hạn theo ca**
(`late_grace`/`early_grace`) · `lateness_of` ([:560](../../crates/platform-web/src/attendance/engine.rs#L560))
tách vi phạm **dưới 30 phút / từ 30 phút** · `summarize` ([:575](../../crates/platform-web/src/attendance/engine.rs#L575))
ra `demote_flag` khi số lần vi phạm ≥ 30 phút đạt ngưỡng ·
`ot_split` ([:770](../../crates/platform-web/src/attendance/engine.rs#L770)) tách giờ làm thêm theo
**ngày thường / ngày nghỉ tuần / ngày lễ × ngày / đêm** · `ip_allowed`
([:865](../../crates/platform-web/src/attendance/engine.rs#L865)) kiểm dải IP ·
`geo_distance` ([:748](../../crates/platform-web/src/attendance/engine.rs#L748)) ·
`parse_device_csv` ([:980](../../crates/platform-web/src/attendance/engine.rs#L980)) đọc **tệp xuất của
máy chấm công**, nhận diện cột theo 6 nhóm từ đồng nghĩa tiếng Việt lẫn tiếng Anh — `H_USER` có
`enrollnumber`, `enrollno`, `acno`, `mavienchuc`; `H_DEV` có `sn`, `machine`, `terminal`
([:907](../../crates/platform-web/src/attendance/engine.rs#L907)).

`Cal::day_type` ([svc.rs:165](../../crates/platform-web/src/attendance/svc.rs#L165)) phân ngày lễ /
cuối tuần / thường, **ngày làm bù tính là ngày thường**; `is_working_day`
([:154](../../crates/platform-web/src/attendance/svc.rs#L154)) có công tắc **thứ Bảy làm việc**.

**Quyền**: 4 mã ([attendance.rs:24](../../crates/platform-web/src/attendance.rs#L24)) —
`attendance.manage` · `attendance.schedule` · `attendance.view_all` · `attendance.proxy`; gán mặc định
`director → view_all`, `hr → manage+schedule+proxy`, `manager → schedule+proxy`
([:61](../../crates/platform-web/src/attendance.rs#L61)). Thực thể per-object `attendance_correction`
([:34](../../crates/platform-web/src/attendance.rs#L34)): xem = người đề xuất ∨ người duyệt ∨ người có
phạm vi xem bảng công của người đề xuất; **đính kèm chỉ hai người đầu** — admin không vượt.

**66 tuyến HTTP**: 17 ở [r_core.rs:26](../../crates/platform-web/src/attendance/r_core.rs#L26)
(meta, punch, shifts, settings, groups, schedule + copy-week + publish, swaps) · 26 ở
[r_requests.rs:29](../../crates/platform-web/src/attendance/r_requests.rs#L29) (corrections, overtime
+ preview + revoke + actual + confirm-actual, import, punches, my, violations, timesheet + lock +
approvals + approve + reject + unlock) · 23 ở
[r_ext.rs:24](../../crates/platform-web/src/attendance/r_ext.rs#L24) (locations, policies, open-shifts
+ claim, open-claims, unavailability, schedule-locks, proxy-punch, confirmations + remind + respond,
month-summary, timesheet/print).

**Chốt công**: `att_timesheets.status` `open → locked → approved`, có `unlock_reason`, `return_reason`,
`confirm_deadline` và **ảnh chụp dữ liệu** (`snapshot`)
([0018:78](../../crates/platform-core/migrations/0018_attendance.sql#L78));
`is_locked` ([svc.rs:524](../../crates/platform-web/src/attendance/svc.rs#L524)) khóa mọi thao tác
trong tháng đã `locked` hoặc `approved`.

**Sang lương**: 11 cột hệ thống `att.*` cho Payroll
([payroll/svc.rs:449](../../crates/platform-web/src/payroll/svc.rs#L449)) — `standard_days`,
`work_days`, `paid_leave_days`, `unpaid_leave_days`, `ot_normal`, `ot_weekend`, `ot_holiday`,
`ot_night`, `ot_weighted`, `late_count`, `late_minutes`; bảng lương mẫu đã dùng sẵn
`NGAY_CHUAN`/`NGAY_KHONG_LUONG` ([payroll/cfg.rs:335](../../crates/platform-web/src/payroll/cfg.rs#L335)).

### 3.2 `timeoff` — Nghỉ phép – Công tác

Schema: [0017_timeoff.sql](../../crates/platform-core/migrations/0017_timeoff.sql) — **9 bảng** `to_`:
`to_types` ([:7](../../crates/platform-core/migrations/0017_timeoff.sql#L7)) ·
`to_requests` ([:27](../../crates/platform-core/migrations/0017_timeoff.sql#L27)) ·
`to_request_days` ([:48](../../crates/platform-core/migrations/0017_timeoff.sql#L48)) ·
`to_balances` ([:56](../../crates/platform-core/migrations/0017_timeoff.sql#L56)) ·
`to_history` ([:61](../../crates/platform-core/migrations/0017_timeoff.sql#L61)) ·
`to_allocations` ([:66](../../crates/platform-core/migrations/0017_timeoff.sql#L66)) ·
`to_comp_grants` ([:73](../../crates/platform-core/migrations/0017_timeoff.sql#L73)) ·
`to_ledger` ([:82](../../crates/platform-core/migrations/0017_timeoff.sql#L82)) ·
`to_templates` ([:89](../../crates/platform-core/migrations/0017_timeoff.sql#L89)).

**8 loại nghỉ gieo sẵn, mỗi loại dẫn đúng điều luật**
([SEED_TYPES, timeoff.rs:83](../../crates/platform-web/src/timeoff.rs#L83)):

| Mã | Tên | kind | Trả lương | Quỹ | Theo giờ | Tính ngày làm việc | Cần giấy tờ | Nộp trước | Người duyệt | Trần |
|---|---|---|---|---|---|---|---|---|---|---|
| `PN` | Nghỉ phép năm | leave | có | `pool` | có | không | không | 3 ngày | theo thời lượng | – |
| `VR` | Nghỉ việc riêng hưởng lương | leave | có | `none` | không | không | **có** | 1 | theo thời lượng | **3 ngày** |
| `KL` | Nghỉ không hưởng lương | leave | **không** | `none` | không | không | không | 1 | **Giám đốc** | – |
| `OM` | Nghỉ ốm đau (BHXH) | leave | không | `none` | không | không | **có** | 0 | theo thời lượng | – |
| `TS` | Nghỉ thai sản | leave | không | `none` | không | không | **có** | 0 | theo thời lượng | – |
| `HT` | Đi học tập trung (không được phân công) | leave | có | `none` | không | không | **có** | 3 | **Giám đốc** | – |
| `CT` | Đi họp, công tác bên ngoài cơ quan | **business** | có | `none` | không | **CÓ** | không | 0 | Phụ trách phòng | – |
| `NB` | Nghỉ bù | leave | có | **`comp`** | có | không | không | 1 | theo thời lượng | – |

Mô tả từng loại trích thẳng **BLLĐ 2019 Điều 113–115**, **Luật BHXH**, **Nội quy QĐ 14/QĐ-BQLDA-HCTH
Điều 4–5**, **Quy chế QĐ 09/QĐ-BQLDA-HCTH Điều 4 và Điều 9**. Loại `PN` còn mang sẵn một ghi chú
**mâu thuẫn quy định đã phát hiện** (Nội quy đòi nộp trước 3 ngày, Hướng dẫn chấm điểm ghi 1 ngày — hệ
thống chọn mức chặt hơn và ghi rõ chờ Ban Giám đốc thống nhất)
([NOTE_PN, timeoff.rs:79](../../crates/platform-web/src/timeoff.rs#L79)).

**Danh mục** ([util.rs:346–362](../../crates/platform-web/src/timeoff/util.rs#L346)): buổi `full/am/pm`
· trạng thái **4** `pending/approved/rejected/cancelled` · **quỹ 3** `carried` Phép tồn năm trước /
`annual` Phép năm / `comp` Nghỉ bù · **cách trừ quỹ 3** `none/pool/comp` · **luật người duyệt 5**
`duration/dept_head/leader/director/user` · **loại 2** `leave/business` · **11 loại bút toán** quỹ phép
(`grant · accrual · deduct · refund · adjust · carry · expire · comp_grant · comp_adjust ·
comp_revoke · comp_expire`).

**14 khóa thiết lập** `timeoff.*` ([util.rs:277](../../crates/platform-web/src/timeoff/util.rs#L277)):
`annual_base 12` · `seniority_step_years 5` · `urgent_late_days 3` · `carry_expiry` ·
`hours_per_day 8` · `hour_rounding 30` · `work_start 07:30` / `work_end 17:00` /
`break_start 11:30` / `break_end 13:00` · `accrual_mode annual|monthly` · `carry_max` ·
`deduct_order ["carried","annual","comp"]` · `comp_expiry_months 6`.

**Quỹ phép năm** ([entitlement, fund.rs:248](../../crates/platform-web/src/timeoff/fund.rs#L248)):
`seniority = floor((năm - năm vào làm) / seniority_step_years)`, `full = annual_base + seniority`; năm
đầu **tính theo tháng** (`months = 12 - tháng vào + 1`, **trừ 1 nếu vào sau ngày 15**), làm tròn.
`carry_expiry` ([:273](../../crates/platform-web/src/timeoff/fund.rs#L273)) cho phép đặt **hạn dùng phép
tồn** (có xử lý 29/02); `target_annual` ([:297](../../crates/platform-web/src/timeoff/fund.rs#L297))
cộng dồn theo tháng khi `accrual_mode = monthly`; `sync_annual_ledger`
([:316](../../crates/platform-web/src/timeoff/fund.rs#L316)) đồng bộ sổ cấp phép **idempotent**;
`allocate` ([:381](../../crates/platform-web/src/timeoff/fund.rs#L381)) phân bổ từng ngày vào từng quỹ
theo `deduct_order`, **ghi rõ năm tham chiếu** (`ref_year`) nên đơn vắt hai năm trừ đúng quỹ từng năm.

**Ma trận duyệt cứng** ([resolve_approver, plan.rs:60](../../crates/platform-web/src/timeoff/plan.rs#L60)):
luật `duration` → ≤ 0,5 ngày: **Phụ trách phòng**; ≤ 1 ngày: **Lãnh đạo Ban phụ trách phòng**; > 1 ngày:
**Giám đốc** — mỗi nhánh kèm **căn cứ bằng chữ** dẫn QĐ 09 Điều 4 khoản 1.a(ii) ghi vào cột
`approver_basis`. Nếu người duyệt ở cấp đó **chính là người nộp đơn** hoặc chưa được phân công thì
**tự leo cấp** `head → leader → director` và ghi rõ lý do leo cấp
([:102](../../crates/platform-web/src/timeoff/plan.rs#L102)); đơn của chính Giám đốc chuyển thành
**tự đăng ký, ghi nhận để báo cáo UBND phường**
([:118](../../crates/platform-web/src/timeoff/plan.rs#L118)).

**`plan()`** ([plan.rs:175](../../crates/platform-web/src/timeoff/plan.rs#L175)) kiểm trong một lượt:
loại còn hiệu lực · cho phép theo giờ · ngày hợp lệ · tối đa 1 năm mỗi đơn · **bỏ ngày không làm việc**
· trần ngày mỗi đơn · bắt buộc địa điểm với loại `business` · người nhận bàn giao phải khác người nộp ·
**nghỉ đột xuất** (hạn hoàn thiện = ngày trở lại + `urgent_late_days` ngày làm việc, quá hạn thì báo
thẳng *"bị xác định là NGHỈ VIỆC KHÔNG PHÉP"*) · **nộp trước N ngày làm việc** (`late_policy` =
`block` chặn hay `warn` ghi nhận nộp muộn) · **trần số đơn mỗi tháng theo loại** · **trùng giờ với đơn
khác** (so theo buổi, nghỉ theo giờ so theo khung phút) · **đủ quỹ** · **bắt buộc giấy tờ**. Trả về
`warnings` để người duyệt thấy.

**32 tuyến HTTP** ([timeoff.rs:252](../../crates/platform-web/src/timeoff.rs#L252)): types CRUD ·
settings · **preview** (xem trước trước khi nộp) · requests GET/POST/PUT · **bulk** (tạo hộ hàng loạt,
tối đa **300** mã, [req.rs:310](../../crates/platform-web/src/timeoff/req.rs#L310)) ·
**bulk-approve** (tối đa **50** đơn, từng đơn đi đúng đường duyệt lẻ nên không đơn nào bỏ qua kiểm
quyền, [timeoff.rs:221](../../crates/platform-web/src/timeoff.rs#L221)) · approve/reject/cancel ·
**docx** · calendar · today · balances (xem, tất cả, nhập Excel, **carry-over**, **accrue**, ấn định) ·
report · summary · **ledger** + ledger/report · **comp** (quỹ nghỉ bù: xem, cộng tay, thu hồi) ·
overview · templates (+ sample, + variables).

**Quyền 3 mã** ([timeoff.rs:111](../../crates/platform-web/src/timeoff.rs#L111)): `timeoff.manage` ·
`timeoff.view_all` · **`timeoff.period_override`** (tạo/sửa/duyệt/hủy đơn thuộc tháng **đã chốt bảng
công**). Per-object ([can_view, fund.rs:156](../../crates/platform-web/src/timeoff/fund.rs#L156)):
người nộp ∨ người tạo hộ ∨ người duyệt ∨ người đã quyết ∨ **người nhận bàn giao** ∨ trưởng phòng quản
lý phòng đó ∨ **người được ủy quyền**; `can_decide`
([:172](../../crates/platform-web/src/timeoff/fund.rs#L172)) chỉ khi đơn còn `pending`.

**Nối hai phân hệ**: `to_comp_grants` nhận giờ làm thêm đã duyệt chọn hình thức *nghỉ bù* từ module
Chấm công (`Env::upsert_comp_grant` / `revoke_comp_grant`,
[timeoff.rs:11](../../crates/platform-web/src/timeoff.rs#L11)); ngược lại `evaluate_day` của Chấm công
đọc đơn nghỉ để ra ký hiệu và số công. Khóa kỳ đi **một chiều từ bảng công sang đơn nghỉ**:
`locked_months` ([fund.rs:218](../../crates/platform-web/src/timeoff/fund.rs#L218)) đọc
`att_timesheets` rồi chặn, trừ người có `timeoff.period_override`
([:240](../../crates/platform-web/src/timeoff/fund.rs#L240)). Sự kiện `timeoff.approved` phát sau
commit và **không chứa lý do nghỉ** ([approved_payload, timeoff.rs:161](../../crates/platform-web/src/timeoff.rs#L161)).

---

## 4. KHÁC BIỆT THẬT

| # | Khác biệt | Base (bằng chứng) | CloneBase (bằng chứng) |
|---|---|---|---|
| 1 | **Công thức tính công do khách tự viết** (biến chính/phụ/trung gian, hàm `IF`/`AND`, biến hệ thống `checkin`/`shift_from`) | Bài *"Cách thiết lập công thức lên Timesheet"*; cột *các biến phụ* trong file xuất | Động cơ **cứng trong mã**: `evaluate_day` ([engine.rs:257](../../crates/platform-web/src/attendance/engine.rs#L257)) + ân hạn `late_grace`/`early_grace` theo ca ([0018:11](../../crates/platform-core/migrations/0018_attendance.sql#L11)). Không có bảng công thức, không có biến phụ |
| 2 | **Shift Policy**: khoảng thời gian một log được tính là checkin / checkout (sớm nhất, muộn nhất, thời điểm quy về) **khai riêng từng ca** | FAQ *"Ý nghĩa của Shift Policies là gì?"* | Cửa sổ nhận log là **thiết lập toàn cơ quan**: `window_before 180` / `window_after 360` phút ([svc.rs:94](../../crates/platform-web/src/attendance/svc.rs#L94)), ghép bằng `assign_punches` ([engine.rs:201](../../crates/platform-web/src/attendance/engine.rs#L201)). Không khai được theo từng ca |
| 3 | **Nhiều ca trong một ngày** + **ca bổ sung** cho một số người, có cờ *Bắt buộc đi làm* | Bài *"Cách thêm/bớt ca làm việc"*, *"Cách tạo Ca bổ sung"*; cú pháp nhập công `1;1` cho hai ca | **Đúng một ca mỗi người mỗi ngày**: `UNIQUE (user_id, date)` ([0018:31](../../crates/platform-core/migrations/0018_attendance.sql#L31)). Nửa ngày làm bằng **ca riêng** `HCS`/`HCC` 0,5 công ([attendance.rs:88](../../crates/platform-web/src/attendance.rs#L88)) |
| 4 | **Chu kỳ công lệch tháng dương lịch** (*Period Start Date* + *Start from: This/Prev month*) | Bài *"Cài đặt ngày bắt đầu của mỗi chu kì"* | Kỳ là **tháng dương lịch**: `att_timesheets.month TEXT UNIQUE` ([0018:79](../../crates/platform-core/migrations/0018_attendance.sql#L79)), `month_of(date)` cắt `YYYY-MM` |
| 5 | **Nhiều lịch làm việc song song**, mỗi lịch một bảng công, một công thức, một **Owner Timesheet** riêng | Bài *"Thêm quản lý từng lịch làm việc - Owner Timesheet"*, *"Cách thêm bảng công vào chu kỳ"* | **Một bảng công cho cả cơ quan mỗi tháng**. `att_groups` chỉ để **phân ca** (`schedule_only`, [0018:18](../../crates/platform-core/migrations/0018_attendance.sql#L18)), không phải để tách bảng công |
| 6 | **Chấm công bằng Wifi (Router MAC + IP), ảnh chụp, Face Matching, sinh trắc học thiết bị, reCAPTCHA** | Bốn bài: Face Matching, sinh trắc học, lỗi Checkin Mobile, lỗi Checkin Wifi | Chỉ **IP và GPS**: `PUNCH_MODES` 5 giá trị ([svc.rs:30](../../crates/platform-web/src/attendance/svc.rs#L30)); `att_punches` có `lat/lng/accuracy/location_id/distance/method`, **không có cột MAC, ảnh hay khuôn mặt** ([0018:40](../../crates/platform-core/migrations/0018_attendance.sql#L40)) |
| 7 | **Client chấm công theo từng văn phòng**, mỗi client một `client_token`, mã chấm công **theo từng văn phòng** (một người nhiều mã) | API `v1/cloud/*` dùng `client_token`; FAQ *"1 emp có thể nhận nhiều checkin code ở nhiều văn phòng"* | Không có khái niệm văn phòng/client. Chính sách nơi chấm đặt ở `att_punch_policies(scope, target_id)` — theo **người hoặc phòng**, không theo văn phòng ([0018:96](../../crates/platform-core/migrations/0018_attendance.sql#L96)) |
| 8 | **Base Checkin Client đẩy dữ liệu trực tiếp** (TCP/UDP cổng 4370, ZK/Bio/HIK) + 3 endpoint realtime/mass_sync | Bài *"Cách kết nối máy chấm công với Base Checkin Client"* + API | **Chỉ nhập tệp**: `POST /api/attendance/import` (giới hạn 6 MiB, [r_requests.rs:45](../../crates/platform-web/src/attendance/r_requests.rs#L45)) với `parse_device_csv`. Không có đường realtime, không có cầu nối thiết bị. **Xem lại mục 5.2** |
| 9 | **Nhóm đề xuất** là đơn vị cấu hình: luồng duyệt, trường, mẫu in, giới hạn, quỹ ưu tiên — tất cả theo nhóm; nhân bản được | Bài *"Cách tạo nhóm đề xuất"*, *"Nhân bản 1 nhóm đề xuất"*; API `group/list`, `group/get` | Đơn vị là **loại nghỉ** `to_types` ([0017:7](../../crates/platform-core/migrations/0017_timeoff.sql#L7)) — sửa được nhưng mỗi loại **một người duyệt theo một luật**, không có luồng. Không nhân bản |
| 10 | **Bốn loại người duyệt dựng được + xếp thứ tự + 3 quy trình (đồng thời / lần lượt / một người)** và **người duyệt theo điều kiện có công thức** | Năm bài riêng về người duyệt cố định / linh động / QLTT / có điều kiện / hình thức duyệt | **Một người duyệt**, suy ra từ ma trận cứng `resolve_approver` ([plan.rs:60](../../crates/platform-web/src/timeoff/plan.rs#L60)); `to_requests` chỉ có **một** cột `approver_id` ([0017:37](../../crates/platform-core/migrations/0017_timeoff.sql#L37)). Không có duyệt nhiều cấp, không rẽ nhánh điều kiện |
| 11 | **Người xác nhận** tách khỏi người duyệt (bắt buộc với đơn theo giờ, kiểm log chấm công khớp đơn) và **chuyển tiếp** đơn | Bài *"Thiết lập mẫu đề xuất nghỉ theo giờ"*, *"Xử lý đề xuất xin nghỉ"*; API `s=confirmed,unconfirmed` | Không có vai trò xác nhận, không có chuyển tiếp. Trạng thái **4** giá trị ([util.rs:347](../../crates/platform-web/src/timeoff/util.rs#L347)) so với **8** của Base |
| 12 | **Người theo dõi** (follower) mặc định theo nhóm, thêm/bớt/xếp thứ tự | Bài *"Cách thêm người theo dõi mặc định trong 1 đề xuất"* | Không có. Phạm vi xem suy ra từ vai trò: nộp / tạo hộ / duyệt / **nhận bàn giao** / trưởng phòng / được ủy quyền ([fund.rs:156](../../crates/platform-web/src/timeoff/fund.rs#L156)) |
| 13 | **Trường dữ liệu tùy chỉnh 10 loại**, kể cả **Bảng** có định nghĩa cột | Bài *"Cách thêm trường dữ liệu tùy chỉnh trong 1 nhóm đề xuất"* | Không có. `to_requests` là **cột nghiệp vụ cố định** (`reason`, `location`, `handover_user_id`, `handover_note`, `is_urgent`, `urgent_deadline`…, [0017:27](../../crates/platform-core/migrations/0017_timeoff.sql#L27)) |
| 14 | **SLA** là trạng thái thật (`overdue`, `warning`), có *SLA để duyệt* và *SLA để xác nhận* riêng | API `s=overdue,warning`; bài tạo nhóm và bài mẫu theo giờ | Không có SLA duyệt. Chỉ có **hạn hoàn thiện đơn nghỉ đột xuất** `urgent_deadline` ([0017:34](../../crates/platform-core/migrations/0017_timeoff.sql#L34)) và hạn xác nhận **bảng công** `confirm_deadline` ([0018:84](../../crates/platform-core/migrations/0018_attendance.sql#L84)) |
| 15 | **Phép thâm niên là một quỹ riêng** trong thứ tự trừ: Phép tồn → **Thâm niên** → Phép trong năm → Nghỉ bù | Bài *"Cách cài đặt thứ tự trừ phép trong đơn Timeoff"* và bài tạo nhóm, cả hai nêu đúng 4 bậc | Thâm niên **gộp vào phép năm** (`full = base + seniority`, [fund.rs:268](../../crates/platform-web/src/timeoff/fund.rs#L268)); quỹ chỉ **3**: `carried/annual/comp` ([util.rs:348](../../crates/platform-web/src/timeoff/util.rs#L348)). **Xem lại mục 5.1** |
| 16 | **Thứ tự ưu tiên quỹ đặt theo từng nhóm**, và có thể để **nhân sự tự chọn quỹ** (phép năm / phép bù / chọn theo từng ca) | Bài *"Cách cài đặt thứ tự trừ phép"* mục 1 và 2.1 | Thứ tự là **một thiết lập toàn cơ quan** `deduct_order` ([util.rs:283](../../crates/platform-web/src/timeoff/util.rs#L283)); `fund_mode` lấy từ **loại nghỉ**, người nộp **không chọn được** ([req.rs:180](../../crates/platform-web/src/timeoff/req.rs#L180)) |
| 17 | **Hủy đơn trả phép về quỹ "Phép tồn"** | Bài tạo nhóm: *"khi hủy timeoff thì mặc định trả bù phép vào Phép tồn"* | Trả **đúng quỹ đã trừ** theo `to_allocations.fund` + `ref_year` ([0017:66](../../crates/platform-core/migrations/0017_timeoff.sql#L66)), bút toán `refund` ([util.rs:359](../../crates/platform-web/src/timeoff/util.rs#L359)). **Khác biệt có chủ ý** — chính xác hơn, không phải thiếu |
| 18 | **Khóa duyệt theo khoảng ngày nghỉ bất kỳ**, đặt lúc nào cũng được, kèm *Nhắc nhở phê duyệt* | Bài *"Cách khóa duyệt đề xuất ở Timeoff"* | Khóa theo **tháng** và **bắt nguồn từ bảng công**, không đặt trực tiếp ở Nghỉ phép ([fund.rs:218](../../crates/platform-web/src/timeoff/fund.rs#L218)). **Xem lại mục 5.4** |
| 19 | **Đồng bộ đơn sang Google Calendar** (mỗi ca = một sự kiện + email) | Bài *"Hướng dẫn đồng bộ lịch nghỉ phép/ vắng mặt vào Lịch Google calendar"* | Không có. Trong `timeoff/` không có mã nào gọi Google; `calendar` ([bal.rs:249](../../crates/platform-web/src/timeoff/bal.rs#L249)) là **lịch vắng mặt nội bộ** |
| 20 | **Gửi bảng công cho từng nhân sự qua email**, mẫu tự thiết kế với 13 biến hệ thống + biến tự tạo theo ca/ngày | Bài *"Cách gửi bảng công cho nhân sự"* | Không gửi email bảng công. Thay bằng **xác nhận bảng công trong hệ thống**: `att_confirmations` + nhắc + phản hồi ([0018:118](../../crates/platform-core/migrations/0018_attendance.sql#L118)) |
| 21 | **Xuất Excel 4 mẫu + xuất theo từng nhân sự thành nhiều file** | Bài *"Bảng công hỗ trợ xuất excel những thông tin gì"*, *"Cách xuất bảng công Timesheet"* | Một đường **in bảng công** `GET /api/attendance/timesheet/print` ([r_ext.rs:46](../../crates/platform-web/src/attendance/r_ext.rs#L46)); mọi `?format=xlsx` của Nghỉ phép **chuyển về Node** ([timeoff.rs:137](../../crates/platform-web/src/timeoff.rs#L137)) |
| 22 | **Ca "Nghỉ có lương" / "Nghỉ không lương" là loại ca** trong lịch làm việc | Bài *"Cách thêm/bớt ca làm việc"*, mục Loại ca | Trả lương / không trả lương là thuộc tính **của loại nghỉ** (`to_types.paid`, [0017:11](../../crates/platform-core/migrations/0017_timeoff.sql#L11)), không phải của ca |
| 23 | **Chỉ hỗ trợ múi giờ GMT+7** — Base tự khai là giới hạn | FAQ *"Nhân sự ở nước ngoài checkin như thế nào?"* | Cũng một múi giờ, nhưng là **lựa chọn đúng phạm vi** (một cơ quan, một trụ sở), không phải giới hạn sản phẩm |
| 24 | **Base tự khai không tạo được đơn nghỉ cho ca qua đêm** (*Shift … is too short*) | FAQ *"Các mã lỗi thường gặp khi thao tác trên Timeoff"* mục 8 | Ca qua đêm là **ca hạng nhất**: `shift_geometry` cộng 86400 khi `end <= start` ([engine.rs:140](../../crates/platform-web/src/attendance/engine.rs#L140)), ca gieo sẵn `BVD` 18:00–06:00 và `BV24` 24 giờ ([attendance.rs:91](../../crates/platform-web/src/attendance.rs#L91)) |

### CloneBase có mà Base (theo 76 bài + API) KHÔNG có

| # | Chức năng | Bằng chứng |
|---|---|---|
| A | **Làm thêm giờ là một phân hệ con đầy đủ, theo đúng BLLĐ**: tách giờ theo ngày thường / ngày nghỉ tuần / ngày lễ × ngày / **đêm**, hệ số **150/200/300 %** + phụ cấp đêm 30 % + 20 % làm thêm ban đêm vào ngày làm thêm, trần **12 giờ/ngày · 40 giờ/tháng · 200 giờ/năm** | `ot_split` ([engine.rs:770](../../crates/platform-web/src/attendance/engine.rs#L770)); `setting_defaults` ([svc.rs:77–92](../../crates/platform-web/src/attendance/svc.rs#L77)). Base tách hẳn ra app **Overtime** nên 21 bài Timesheet không nói gì về giờ làm thêm |
| B | **Khai báo giờ làm thêm thực tế rồi xác nhận** (đăng ký → duyệt → khai thực tế → xác nhận → thu hồi), có dung sai | `att_overtime.actual_*` ([0018:65](../../crates/platform-core/migrations/0018_attendance.sql#L65)); 2 tuyến `actual` + `confirm-actual` ([r_requests.rs:42](../../crates/platform-web/src/attendance/r_requests.rs#L42)); `ot_require_actual`, `ot_actual_tolerance 15` |
| C | **Quy đổi giờ làm thêm thành quỹ nghỉ bù có hạn dùng**, nối thẳng sang Nghỉ phép | `OT_COMP` 4 hình thức ([svc.rs:37](../../crates/platform-web/src/attendance/svc.rs#L37)) → `to_comp_grants.expires_on` ([0017:76](../../crates/platform-core/migrations/0017_timeoff.sql#L76)), `comp_expiry_months 6`, bút toán `comp_grant/comp_revoke/comp_expire` ([util.rs:361](../../crates/platform-web/src/timeoff/util.rs#L361)) |
| D | **Duyệt bảng công nhiều cấp** (người lập → trưởng phòng → HC-TH → Giám đốc), có **trả lại kèm lý do** và **ảnh chụp dữ liệu** mỗi lần chốt | `APPROVAL_LEVELS` ([svc.rs:43](../../crates/platform-web/src/attendance/svc.rs#L43)); `att_sheet_approvals` ([0018:123](../../crates/platform-core/migrations/0018_attendance.sql#L123)); `return_reason`, `snapshot` ([0018:82](../../crates/platform-core/migrations/0018_attendance.sql#L82)) |
| E | **Nhân sự xác nhận bảng công của mình**, có hạn, có nhắc đếm số lần, có phản hồi của HC-TH | `att_confirmations` + `att_confirm_reminders` ([0018:118](../../crates/platform-core/migrations/0018_attendance.sql#L118)); 4 tuyến `confirmation(s)` ([r_ext.rs:41](../../crates/platform-web/src/attendance/r_ext.rs#L41)) |
| F | **Ca trống cho người đăng ký nhận** + **báo bận** + **khóa phân ca theo khoảng ngày** | `att_open_shifts` / `att_open_claims` ([0018:101](../../crates/platform-core/migrations/0018_attendance.sql#L101)) · `att_unavailability` ([:110](../../crates/platform-core/migrations/0018_attendance.sql#L110)) · `att_schedule_locks` ([:114](../../crates/platform-core/migrations/0018_attendance.sql#L114)). Base Timesheet chỉ có *ca bổ sung do quản lý gán* |
| G | **Đổi ca giữa hai người** có luồng duyệt riêng | `att_swaps` ([0018:70](../../crates/platform-core/migrations/0018_attendance.sql#L70)) + 5 tuyến ([r_core.rs:38](../../crates/platform-web/src/attendance/r_core.rs#L38)) |
| H | **Ngày làm bù** là một loại ngày trong lịch (`kind = makeup`), tính như ngày thường cho làm thêm | [0033_holidays.sql:20](../../crates/platform-core/migrations/0033_holidays.sql#L20); `Cal::day_type` ([svc.rs:165](../../crates/platform-web/src/attendance/svc.rs#L165)) |
| I | **Sổ cái quỹ phép 11 loại bút toán** — cấp, cộng dồn, trừ, hoàn, điều chỉnh, kết chuyển, hết hạn, và 4 loại cho nghỉ bù; có báo cáo | `to_ledger` ([0017:82](../../crates/platform-core/migrations/0017_timeoff.sql#L82)); `LEDGER_KINDS` ([util.rs:358](../../crates/platform-web/src/timeoff/util.rs#L358)); 2 tuyến `ledger` |
| J | **Phân bổ phép ghi theo năm tham chiếu**, nên đơn vắt hai năm trừ đúng quỹ từng năm | `to_allocations.ref_year` ([0017:69](../../crates/platform-core/migrations/0017_timeoff.sql#L69)); `per_year` trong `plan()` ([plan.rs:343](../../crates/platform-web/src/timeoff/plan.rs#L343)) |
| K | **Cộng dồn phép theo tháng** (`accrual_mode = monthly`) và **năm đầu tính theo tháng vào làm, trừ nửa tháng nếu vào sau ngày 15** | `target_annual` ([fund.rs:297](../../crates/platform-web/src/timeoff/fund.rs#L297)); `entitlement` ([:263](../../crates/platform-web/src/timeoff/fund.rs#L263)) |
| L | **Người duyệt tự leo cấp** khi cấp dưới chính là người nộp đơn, và **ghi căn cứ bằng chữ** vào từng đơn | `resolve_approver` ([plan.rs:102](../../crates/platform-web/src/timeoff/plan.rs#L102)); cột `approver_basis` ([0017:37](../../crates/platform-core/migrations/0017_timeoff.sql#L37)) |
| M | **Xem trước đơn trước khi nộp** — trả về số ngày, quỹ bị trừ, người duyệt, cảnh báo, trước khi ghi gì | `GET /api/timeoff/preview` ([timeoff.rs:257](../../crates/platform-web/src/timeoff.rs#L257)); `plan()` dùng chung cho preview và create |
| N | **Ký hiệu bảng công có thứ tự ưu tiên 15 mức** khi một ngày chồng nhiều loại (lễ + thai sản + công tác…) | `symbol_defaults().priority` ([svc.rs:64](../../crates/platform-web/src/attendance/svc.rs#L64)); `symbol_code` ([engine.rs:638](../../crates/platform-web/src/attendance/engine.rs#L638)) |
| O | **Cờ hạ bậc thi đua** từ số lần đi muộn / về sớm ≥ 30 phút | `demote_flag` ([engine.rs:633](../../crates/platform-web/src/attendance/engine.rs#L633)); `lateness_of` tách mốc 30 phút ([:560](../../crates/platform-web/src/attendance/engine.rs#L560)) |
| P | **Chia nửa ngày theo tỷ lệ giờ thật**, không phải 0,5 cứng — ca 07:30–11:30 / 13:00–17:00 cho buổi sáng đúng 4/8 | `am_frac` trong `evaluate_day` ([engine.rs:324](../../crates/platform-web/src/attendance/engine.rs#L324)) |
| Q | **Nghỉ theo giờ cắt giao với giờ ca và trừ giờ nghỉ trưa**, làm tròn theo bước cấu hình (30 phút) | `hourly_span` ([plan.rs:148](../../crates/platform-web/src/timeoff/plan.rs#L148)); phần `hourly` của `evaluate_day` ([engine.rs:380](../../crates/platform-web/src/attendance/engine.rs#L380)) |
| R | **Mỗi loại nghỉ mang sẵn căn cứ pháp lý và ghi chú mâu thuẫn quy định** | `SEED_TYPES` ([timeoff.rs:83](../../crates/platform-web/src/timeoff.rs#L83)); `NOTE_PN` ([:79](../../crates/platform-web/src/timeoff.rs#L79)) |
| S | **Sự kiện `timeoff.approved` không mang lý do nghỉ** — dữ liệu sức khỏe không rò sang module khác | `approved_payload` ([timeoff.rs:161](../../crates/platform-web/src/timeoff.rs#L161)): chép đúng 16 khóa, không có `reason` |
| T | **Duyệt hàng loạt vẫn đi đúng đường duyệt từng đơn**, đơn lỗi không kéo đơn khác, trả về lý do từng đơn | `bulk_run` ([timeoff.rs:221](../../crates/platform-web/src/timeoff.rs#L221)). Base ngược lại: *"nếu không đủ điều kiện … dừng xử lý tất cả timeoff phía sau đó"* |

---

## 5. Tôi tưởng là thiếu, kiểm lại thì KHÔNG

### 5.1 Phép thâm niên — suýt ghi "CloneBase không có"

`FUNDS` chỉ có ba quỹ `carried / annual / comp`
([util.rs:348](../../crates/platform-web/src/timeoff/util.rs#L348)), trong khi Base nêu rõ **bốn bậc**
*Phép tồn → Phép thâm niên → Phép trong năm → Nghỉ bù*. Tôi gần như viết dòng "ta thiếu phép thâm
niên — một thiếu sót nặng với hệ công chức".

**Sai.** `entitlement` ([fund.rs:248–270](../../crates/platform-web/src/timeoff/fund.rs#L248)) tính
`seniority = floor((năm - năm vào làm) / seniority_step_years)` với
`seniority_step_years = 5` ([util.rs:280](../../crates/platform-web/src/timeoff/util.rs#L280)) rồi
`full = annual_base + seniority` ([:268](../../crates/platform-web/src/timeoff/fund.rs#L268)) — đúng
**BLLĐ 2019 Điều 114: cứ 05 năm làm việc thì thêm 01 ngày**. Giá trị trả ra có hẳn khóa `seniority`,
và cột *Thâm niên* nằm trong file xuất quỹ phép
([bal.rs:367](../../crates/platform-web/src/timeoff/bal.rs#L367)).

Khác biệt thật vì thế **thu hẹp từ "thiếu" xuống "gộp túi"**: Base giữ thâm niên là **một túi riêng**
để trừ trước phép năm thường, CloneBase **cộng vào cùng túi `annual`**. Hệ quả duy nhất: không trả lời
được câu "người này đã dùng hết phần thâm niên chưa". Đã sửa thành dòng 15 ở mục 4.

**Nguyên nhân suýt sai: đếm phần tử một hằng danh sách rồi suy ra tính năng.** `FUNDS` là danh sách
**túi để trừ**, không phải danh sách **nguồn phép**. Y hệt lỗi grep — đọc một khai báo rồi kết luận về
một khai báo khác.

### 5.2 Đọc dữ liệu máy chấm công — tưởng không đọc được

Base có hẳn một app Windows (**Base Checkin Client**) nối TCP tới máy, 7 bài FAQ về lỗi kết nối, và 3
endpoint `v1/cloud/*`. CloneBase chỉ có một tuyến `POST /api/attendance/import`. Tôi định viết "Ban
phải nhập tay, không dùng được máy chấm công".

**Sai.** `parse_device_csv` ([engine.rs:980](../../crates/platform-web/src/attendance/engine.rs#L980))
cùng sáu bảng từ đồng nghĩa ([:907](../../crates/platform-web/src/attendance/engine.rs#L907)) nhận
diện **đúng các cột mà phần mềm máy chấm công xuất ra**: `H_USER` có `enrollnumber`, `enrollno`,
`acno`, `userid`, `machine`-side ids; `H_DT` có `checktime`, `punchtime`, `logtime`; `H_KIND` có
`checktype`, `inout`, `vaora`; `H_DEV` có `sn`, `machine`, `terminal`. Đó là từ vựng ZKTeco/Hikvision,
không phải từ vựng người gõ tay. Cộng `att_imports` ghi số dòng, trùng, lỗi, khoảng ngày
([0018:44](../../crates/platform-core/migrations/0018_attendance.sql#L44)) và `punch_dedupe_seconds 60`
chống đếm trùng.

Khác biệt thật là **đường truyền, không phải dữ liệu**: Base đẩy **thời gian thực** qua một cầu nối
thiết bị; CloneBase **nhập tệp theo lô**. Đã sửa thành dòng 8 ở mục 4.

### 5.3 Chốt công nhiều bước — tưởng ta đơn giản hơn Base

Base có **4 bước** bảng công rồi mới *Khóa dữ liệu* / *Done*; CloneBase chỉ `open → locked → approved`.
Tôi định viết "quy trình chốt công của ta mỏng hơn".

**Sai, và lệch trục.** Bốn bước của Base là bốn bước **chuẩn bị dữ liệu** (sửa log → sửa lịch → chạy
công thức → sửa số công), do **cùng một người** làm; phần **phê duyệt** của Base chỉ có khóa và *Done*,
mở khóa thì Owner. CloneBase tách đúng hai trục:

- **Chuẩn bị**: sửa log, bổ sung chấm công, phân ca, ngày lễ — nhưng **tính công là tự động, không có
  bước "chạy công thức" vì không có công thức để chạy**.
- **Phê duyệt**: `att_sheet_approvals` với **4 cấp** `preparer → dept_head → hcth → director`
  ([0018:123](../../crates/platform-core/migrations/0018_attendance.sql#L123),
  [svc.rs:43](../../crates/platform-web/src/attendance/svc.rs#L43)), **trả lại kèm lý do**
  (`returned_by`, `return_reason`, [0018:85](../../crates/platform-core/migrations/0018_attendance.sql#L85)),
  **nhân sự xác nhận bảng công của mình** có hạn và có nhắc
  ([:118](../../crates/platform-core/migrations/0018_attendance.sql#L118)), và **ảnh chụp dữ liệu** mỗi
  lần chốt (`snapshot`) để sau này đối chiếu.

Và cái bẫy lớn nhất của Base — *"chuyển từ bước 3 sang bước 4 sẽ tính lại toàn bộ và ghi đè dữ liệu sửa
tay"*, buộc người dùng xuất Excel trước khi lùi bước — **CloneBase không có**, vì không có bước chạy
công thức để lùi về. Đây là chỗ CloneBase **hơn**, không phải kém. Đã thành các dòng D, E ở mục 4.

### 5.4 Khóa duyệt đơn nghỉ — tưởng ta không có

Base có menu riêng *Khóa phê duyệt đề xuất* chọn khoảng ngày nghỉ. Trong `timeoff/` không có tuyến nào
tên `lock`. Tôi định ghi "ta không khóa được việc duyệt đơn".

**Sai.** Khóa có, chỉ **đến từ hướng khác**: `locked_months`
([fund.rs:218](../../crates/platform-web/src/timeoff/fund.rs#L218)) đọc thẳng `att_timesheets` của
module Chấm công, và mọi thao tác tạo / sửa / duyệt / hủy đơn chạm tháng đã `locked` hoặc `approved`
đều bị chặn với thông báo nêu đúng ngày chốt
([:244](../../crates/platform-web/src/timeoff/fund.rs#L244)); chỉ quyền
**`timeoff.period_override`** ([timeoff.rs:114](../../crates/platform-web/src/timeoff.rs#L114)) vượt
được, và khi vượt thì hệ thống **vẫn cảnh báo Phòng HCTH rà soát lại bảng công tháng đó**
([:241](../../crates/platform-web/src/timeoff/fund.rs#L241)).

Khác biệt là **đơn vị khóa**: Base khóa **một khoảng ngày tùy ý, đặt lúc nào cũng được**; CloneBase
khóa **theo tháng, và tự động theo trạng thái bảng công** — chặt hơn về logic (không thể có đơn mới
chạm tháng đã chốt) nhưng kém linh hoạt. Đã thành dòng 18 ở mục 4.

### 5.5 Ủy quyền duyệt — tưởng thiếu vì không thấy trong `timeoff/`

Base có một bài dài về ủy quyền (tạm thời / vô thời hạn, kết quả ghi danh nghĩa người ủy quyền). Grep
`uy_quyen` trong `timeoff/` không ra bảng nào.

**Sai.** Ủy quyền nằm ở **module Ủy quyền dùng chung** (`dl_delegations`,
[0009_delegation.sql](../../crates/platform-core/migrations/0009_delegation.sql)), và Nghỉ phép móc vào
bằng `DL_SCOPE = "timeoff"` ([fund.rs:15](../../crates/platform-web/src/timeoff/fund.rs#L15)) +
`is_delegate_for` ([:153](../../crates/platform-web/src/timeoff/fund.rs#L153)) — người được ủy quyền
xem và quyết được đúng những đơn còn `pending` của người ủy quyền, không xem được đơn của chính mình
thay. Và **đúng nguyên tắc Base nêu**, kết quả ghi danh nghĩa người ủy quyền: `to_requests` có hẳn cột
`decided_on_behalf_of` ([0017:41](../../crates/platform-core/migrations/0017_timeoff.sql#L41)) và
`to_history.on_behalf_of` ([:63](../../crates/platform-core/migrations/0017_timeoff.sql#L63)).

**Bài học: một chức năng của Base nằm trong app X không có nghĩa nó phải nằm trong module X của ta.**
Ta gom ủy quyền thành hạ tầng dùng chung cho mọi phân hệ, Base nhân bản nó vào từng app (bài còn ghi
*"ủy quyền ở Account ghi đè ủy quyền ở Timeoff"* — đúng là dấu hiệu nhân bản).

### 5.6 Giới hạn số lần tự bổ sung chấm công — tưởng chỉ Base có

Base có *Tùy chỉnh → Chu kỳ → Giới hạn chấm công* để chặn số đề xuất self-claim mỗi tháng. Tưởng ta
không có nên người dùng lạm dụng được.

**Sai.** `attendance.correction_month_limit = 3`
([svc.rs:87](../../crates/platform-web/src/attendance/svc.rs#L87)) và câu đếm chặn thẳng ở
[r_requests.rs:509](../../crates/platform-web/src/attendance/r_requests.rs#L509): đếm đề xuất
`pending` + `approved` của **cùng người, cùng tháng** trước khi cho tạo. Cùng cơ chế cũng có bên Nghỉ
phép ở mức loại nghỉ (`to_types.max_per_month`,
[0017:24](../../crates/platform-core/migrations/0017_timeoff.sql#L24), kiểm ở
[plan.rs:292](../../crates/platform-web/src/timeoff/plan.rs#L292)).

### Quy tắc rút ra, đề nghị thêm vào `KET-LUAN-BASE-LA-CAI-KHUON.md`

**Quy tắc 6: ranh giới app của Base không phải ranh giới nghiệp vụ — đo một app lẻ sẽ báo thiếu nhầm,
cả hai chiều.**

Bằng chứng từ chính phiên này: một nghiệp vụ chấm công của Base trải trên **bảy app** (Checkin,
Timesheet, Schedule, Hourly, Overtime, Timeoff, HRM) — ca của lịch linh động nằm ở Schedule, giờ làm
thêm nằm ở Overtime, lịch làm việc và chính sách phép nằm ở HRM, còn Timesheet **không có API công
khai nào**. Nếu chỉ đo Timesheet thì kết luận "Base không có làm thêm giờ" — sai. Ngược lại, nếu đo
`timeoff/` của ta rồi kết luận "ta không có ủy quyền duyệt" cũng sai, vì ta đặt ủy quyền ở hạ tầng dùng
chung (mục 5.5). **Phải đối chiếu theo nghiệp vụ, không theo tên app.**

---

## 6. Hai triết lý, không phải ai hơn ai

- **Base**: bán **khuôn để khách tự dựng chính sách công**. Công thức tính công viết bằng hàm kiểu
  Excel trên `checkin`/`shift_from`; Shift Policy khai riêng từng ca; nhóm đề xuất tự dựng với bốn loại
  người duyệt, ba quy trình duyệt, người duyệt rẽ nhánh theo công thức, 10 loại trường tùy chỉnh, 51
  biến mẫu in; chu kỳ công lệch tháng; nhiều lịch làm việc với Owner riêng; năm hình thức chấm công
  (máy, GPS, Wifi/MAC, ảnh, khuôn mặt, sinh trắc học). Hệ quy chiếu là **doanh nghiệp**: quy định giờ
  giấc và khấu trừ là chuyện nội bộ mỗi công ty, nên Base không dám đổ cứng cái nào.
- **CloneBase**: đổ sẵn **đúng luật mà một cơ quan nhà nước phải theo**, và siết đúng chỗ Base để mở.
  Tám loại nghỉ dẫn thẳng BLLĐ 2019 Điều 113–115, Luật BHXH, Nội quy QĐ 14 và Quy chế QĐ 09; phép năm
  12 ngày + 1 ngày mỗi 5 năm thâm niên; ma trận duyệt theo thời lượng nghỉ ghi sẵn căn cứ từng nhánh;
  làm thêm giờ 150/200/300 % với trần 12/40/200 giờ; ca trực bảo vệ 12 giờ và 24 giờ gieo sẵn; bảng
  công duyệt bốn cấp và nhân sự xác nhận; sổ cái quỹ phép 11 loại bút toán.

Nói gọn: **Base cho khách tự viết chính sách; CloneBase thì chính sách đã là luật, nên viết sẵn và
không cho sửa.** Chỗ Base linh hoạt nhất (công thức tính công) chính là chỗ CloneBase cố tình cứng
nhất — vì nếu để mỗi phòng tự viết công thức tính công thì bảng công không còn là căn cứ pháp lý.

Và chỗ CloneBase **thật sự thiếu** không phải là tính năng, mà là **cấu hình theo đơn vị**: một bảng
công cho cả cơ quan, một thứ tự trừ quỹ cho cả cơ quan, một người duyệt cho mỗi loại nghỉ. Đúng phạm vi
một Ban QLDA một trụ sở; sẽ phải xem lại nếu dùng cho nhiều đơn vị
(xem `QUYET-DINH-DA-DON-VI.md`).

---

## 7. Việc tiếp

- [ ] **Duyệt nhiều cấp cho đơn nghỉ** (mục 4 dòng 10) — hiện `to_requests` chỉ một `approver_id`.
      Quyết trước: Ban có thật sự cần hai chữ ký trên một đơn nghỉ không, hay ma trận theo thời lượng
      đã đủ? Nếu cần thì thêm bảng `to_approvals` chứ **không** sửa `approver_id`.
- [ ] **Nhiều ca một ngày** (mục 4 dòng 3) — ràng buộc `UNIQUE (user_id, date)` chặn ca gãy (sáng ca
      hành chính, chiều trực). Với Tổ Bảo vệ hiện chưa vướng; ghi nhận để khi phát sinh thì biết phải
      đổi khóa chính của `att_schedules`.
- [ ] **Phép thâm niên tách túi riêng** (mục 5.1) — cân nhắc tách `seniority` thành quỹ thứ tư để trả
      lời được "đã dùng hết phần thâm niên chưa". Việc nhỏ, chạm `FUNDS` + `allocate` + báo cáo.
- [ ] **Chu kỳ công lệch tháng** (mục 4 dòng 4) — chỉ làm nếu Ban đổi kỳ lương sang 26 → 25. Hiện
      `att_timesheets.month` là `YYYY-MM`, đổi là đổi khóa chính.
- [ ] **Người theo dõi đơn nghỉ** (mục 4 dòng 12) — nhẹ, nhưng cân nhắc kỹ với đơn `OM` (ốm đau) và
      `TS` (thai sản): thêm người theo dõi là **mở rộng phạm vi dữ liệu sức khỏe**. Nếu làm thì phải
      chặn theo loại nghỉ.
- [ ] **Mẫu in**: Base có 51 biến hệ thống; ta có `GET /api/timeoff/templates/variables` — **đối chiếu
      danh sách biến hai bên** để mẫu đơn của Ban in ra đủ chữ ký và ghi chú từng cấp duyệt.
- [ ] Xuất Excel của Nghỉ phép vẫn **chuyển về Node** ([timeoff.rs:137](../../crates/platform-web/src/timeoff.rs#L137))
      — mục chuyển giao còn lại, không phải chức năng thiếu.
- [ ] Đo nốt theo `API-CONG-KHAI-CUA-BASE.md`: **Schedule, Overtime, Payroll, Hourly** — bốn app còn
      lại của chính cụm nghiệp vụ này, để khép kín kết luận ở mục 2.1. Rồi đến Wework, Inside, Meeting,
      E-Hiring.
