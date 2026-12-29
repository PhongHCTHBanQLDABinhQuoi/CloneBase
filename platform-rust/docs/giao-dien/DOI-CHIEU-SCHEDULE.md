# Đối chiếu Phân ca (Base Schedule) ↔ CloneBase `att_*`

Đo 29/12/2026. **Phân hệ đồ sộ nhất của Base**: 72 bài hướng dẫn (64 bài + 8 FAQ, mục lục chính thức
của app). Nguồn: **(1)** `references/modules/base-schedule.md` (skill `base-assistant`, nguồn
help.base.vn) — **(2)** API công khai `documenter.getpostman.com/view/11743220/2s9Ykocgfc`, cuộn hết
trang, **16 đường dẫn** — **(3)** mã CloneBase, đọc khai báo đầy đủ.

> ⚠️ **Tài liệu này ĐÍNH CHÍNH SÁU dòng sai của chính tôi** trong
> [DOI-CHIEU-CHAM-CONG.md](DOI-CHIEU-CHAM-CONG.md) — tệp tôi viết sáng nay. Xem **mục 0**. Nguyên
> nhân đúng bằng thứ mà chính tệp đó dự báo: tôi đo Checkin + Timesheet + Timeoff rồi kết luận về
> *Base*, trong khi sáu năng lực ấy nằm ở **Schedule**.
>
> Đọc kèm [DOI-CHIEU-OVERTIME-HOURLY.md](DOI-CHIEU-OVERTIME-HOURLY.md) (phiên khác, Base Overtime 25
> bài + Hourly 12 bài): phần tăng ca ở đó đo sâu hơn, tệp này chỉ đo phần tăng ca **nằm trong
> Schedule**.

### Giới hạn của lần đo này — nói ngay

- **Bảng phân quyền của Schedule là ẢNH CHỤP.** Bài *"Phân quyền thao tác Schedule"* nêu đúng **6 vai**
  (Owner · App Admin · Quản lý lịch làm việc · Người phân ca · Người duyệt đề xuất · Member) rồi dẫn
  **ba ảnh** cho ba bảng quyền (Cài đặt chung · Phân ca · Chu kì). **Không đọc được nội dung ba bảng
  đó** — mọi câu dưới đây về quyền của Schedule chỉ dựa vào các bài *Cài đặt người phân ca*,
  *Cài đặt quản lý của lịch làm việc*, *Cài đặt người duyệt chuyển ca* và một FAQ.
- Bài *"Hướng dẫn thiết lập công thức tính công trên Schedule"* **chỉ có một dòng** trỏ ra một trang
  bubbleapps ngoài help.base.vn. Bộ công thức gợi ý đầy đủ của Base **không nằm trong 72 bài**.
- API **không hở**: công thức, chu kỳ, các bước bảng công, duyệt bảng công (chỉ đọc được qua
  `request/list`), cấu hình lịch làm việc, giới hạn tăng ca, ca mẫu.

---

## 1. API công khai — 16 đường dẫn, và là **API giàu nhất** của cả cụm chấm công

Gốc `https://schedule.{{domain}}/extapi/`, tất cả **POST**, thân `urlencoded` (riêng `request/list`
dùng `formdata`), xác thực bằng `access_token` hoặc `access_token_v2`.

| Nhóm | Đường dẫn |
|---|---|
| Ca làm việc | `v1/shift/list` · `v1/shift/create` · `v1/shift/edit` · `v1/shift/remove` · `v1/shift/bulk.create` · `v1/shift/bulk.remove` · `v2/shift/edit` · `v2/shift/bulk.edit` |
| Danh mục | `v1/shift/type.list` (loại ca) · `v1/position/list` (vai trò) · `v1/jobsite/list` · `v1/jobsite/create` · `v1/jobsite/edit` · `v1/jobsite/remove` |
| Đề xuất | `v1/request/list` |
| Công | `v1/daypoint/list` |

Khác hẳn Checkin (4 đường, chỉ là ống cho máy chấm công) và Timeoff (4 đường, chỉ đọc): Schedule
**tạo/sửa/xóa ca được qua API, cả hàng loạt**, và có hai phiên bản `v1`/`v2` song song (`v2` bắt buộc
dùng **ca mẫu**: chỉ nhận `template_id`, không nhận giờ rời).

### 1.1 Ba điều chỉ API mới nói rõ

**(a) Ca là một thực thể nhiều chiều.** `shift/list` trả về mỗi ca:

```
id · timesheet_id · employee_id · user_id · date · s_time · e_time
earliest_ci · latest_ci · earliest_co · latest_co     ← giới hạn ra vào ca, THEO TỪNG CA
break · breaks[] · standard_point · standard_hours     ← công chuẩn + giờ chuẩn
type_id (loại ca) · position_id (vai trò) · jobsite_id (địa điểm) · template_id (ca mẫu)
slot · color · note · published · form[] (trường tùy chỉnh) · creator_id
```

`slot` và `thu_tu_ca` trong khối `finalized` là **bằng chứng cứng rằng một ngày có nhiều ca xếp thứ
tự**. `employee_id = 0` khi tạo ca nghĩa là **ca mở** (tài liệu `shift/create` ghi thẳng: *"nếu là ca
mở thì nhập 0 hoặc để trống"*). `position_export` còn mang `wage_rule` và `wage_custom` — **vai trò
gắn quy tắc lương**.

**(b) Mỗi ngày công có HAI lớp số: `computed` và `finalized`.** `daypoint/list` ghi rõ trong phần
*Lưu ý*: *"computed: công hệ thống tính ra. finalized: công cuối cùng, có thể đã được điều chỉnh"*, và
*"API không tính lại công — cần tính toán/tính toán lại trước khi gọi"*. Tức bảng công của Base là
**dữ liệu đã đông cứng (snapshot), không phải tính lúc đọc**.

**(c) Và đây là bằng chứng mạnh nhất cho luận điểm "Base là cái khuôn" trong cả kho:** khóa của hai
khối `computed`/`finalized` trong ví dụ phản hồi chính thức là

```
dilamngayle · timeoff · chile · hople · ca_sang · ca_chieu · working_hour · point · cong_chuan
lich_tps · lich_bep · cadem · ngay_le · phu_cap_com · quan_ly · nghi_le · congthucte
nghi_phep_nam · ca_ngay · ca_qua_dem · is_early · min_early · deduction · addition · is_late · min_late
```

`lich_tps`, `lich_bep` (lịch bếp), `phu_cap_com` (phụ cấp cơm), `congthucte`, `ngayf_nhe` **không phải
trường của Base** — đó là **biến do chính khách hàng trong ví dụ tự đặt**. Nghĩa là: **hình dạng dữ
liệu công mà API trả về phụ thuộc vào việc khách đã viết công thức gì.** Base không có hợp đồng dữ
liệu cố định cho số công, và không thể có — vì số công là thứ khách tự định nghĩa.

**(d) Tập trạng thái và loại đề xuất, lấy từ tham số của `request/list`:**

- `metatype`: **`claim` · `transfer` · `swap` · `return` · `overtime` · `point`** — sáu loại đề xuất
  (nhận ca · chuyển ca · đổi ca · trả ca · làm thêm · **duyệt bảng công**).
- `status`: **`pending` · `approved` · `rejected` · `confirmed` · `canceled` · `converted`** — sáu
  trạng thái; `confirmed` tách khỏi `approved`, và `converted` là **đã quy đổi sang phép bù**.
- Mỗi đề xuất mang `workflow` (`single`…), `followers[]`, `approvals[]`, `reviewers[]` (có
  `status` từng người), `sla`, `confirm_sla`, `deadline`, `confirm_deadline`, `purpose_id`,
  `is_convert_pto`, `paid_hours`, và `results[]` — **nhật ký hành động**
  (`created → approved → confirmed → revoked`).

---

## 2. Base Schedule có gì (nguồn: 72 bài + 16 endpoint)

### 2.1 Schedule là **cái khuôn tính công**, không phải màn phân ca

Mục lục tính năng do chính app công bố chia **4 nhóm**: *Cài đặt chung và Phân quyền* (19 bài) ·
*Phân ca* (12 bài) · *Các thao tác trong bảng công* (11 bài) · *Làm thêm* (14 bài). Phần "khuôn" nằm
gần hết ở nhóm 1.

**Bảy thực thể cấu hình, khách tự dựng, trước khi phân được một ca nào:**

| Thực thể | Bài | Nội dung |
|---|---|---|
| **Vai trò** | *Tạo các vai trò dành cho phân ca* | tên, tên viết tắt, mô tả — *"một nhân viên có thể đảm nhiệm các ca theo Vai trò công việc khác nhau linh hoạt"* |
| **Địa điểm** | *Cài đặt địa điểm* | tên, tên viết tắt, màu, áp cho tất cả lịch hay từng lịch |
| **Loại ca** | *Cài đặt loại ca* | tên, **mã**, mô tả, màu |
| **Khung giờ** | *Cài đặt khung thời gian* | tên, giờ bắt đầu/kết thúc, **cờ ca qua đêm** |
| **Ca mẫu** | *Cài đặt ca mẫu* | giờ, ca qua đêm, nghỉ giữa ca (phút) **hoặc** dùng khung giờ, **công chuẩn**, **vai trò**, **địa điểm**, **loại ca**, lịch làm việc áp dụng, trường tùy chỉnh, và *Cấu hình nâng cao*: **vào ca sớm nhất / muộn nhất / ra ca sớm nhất / muộn nhất** |
| **Trường tùy chỉnh của ca** | *Thêm trường tùy chỉnh cho từng ca* | 4 loại (văn bản, số nguyên, số thập phân, một lựa chọn) — và bài ghi thẳng mục đích: *"dùng các trường tùy chỉnh này để viết công thức tính công riêng cho doanh nghiệp của bạn"* |
| **Ký hiệu bảng công** | *Cài đặt hiển thị ký hiệu* | 13 ký hiệu hệ thống + ký hiệu khách tự thêm |

### 2.2 Công thức tính công — phần quyết định

Bài *"Cài đặt công thức tính công"*: Cài đặt → Lịch làm việc → **Công thức** → *+Thêm* biến, mỗi biến
một tên và một công thức *"sử dụng tương tự như công thức excel"*, có **biến phụ** dùng được bên
trong biến chính. Ví dụ của chính Base:

```
is_late  : if(checkin > s_time, 1, 0)
min_late : if(is_late, (checkin - s_time)/60, 0)
```

Bài *"Test công thức lịch làm việc"* cho biết hệ thống chạy **ba tầng công thức**: **Công thức theo
ca · Công thức làm thêm · Công thức theo ngày**. Khối `computed` của `daypoint/list` xác nhận đúng hai
tầng ca/ngày (`point`/`day_point`, `cong_chuan`/`cong_chuan_ngay`).

**Và Schedule có trình mô phỏng công thức** (*Test công thức*): dựng một trường hợp giả — chọn nhân
sự (hệ thống kéo từ HRM: *vị trí, khu vực chuyên môn, loại nhân sự, vị trí nhân sự, các trường tùy
chỉnh hồ sơ*), chọn ngày, tạo ca với đủ cấu hình, tạo log chấm công, **tạo cả đơn nghỉ (theo ca hoặc
theo giờ) và ca làm thêm** — rồi bấm *Chạy test* để xem kết quả từng tầng, *"thay vì phải chạy bảng
công nhiều lần để ra kết quả như trước"*.

### 2.3 Giới hạn ra vào ca — khái niệm Base coi là trung tâm

Bài riêng *"Sửa giới hạn ra vào ca và áp dụng cho lịch làm việc hiện tại"* định nghĩa: *"khoảng thời
gian cho phép hệ thống ghi nhận dữ liệu chấm công hợp lệ, tính từ trước/sau giờ bắt đầu và kết thúc
ca"*. Ví dụ của Base: ca 08:00–12:00, vào sớm/muộn nhất 15 phút → **chỉ ghi nhận checkin từ 07:45 đến
08:15**; chấm lúc 07:30 **không được ca ghi nhận, dù có chấm thật**.

Khai được ở **ba tầng**: trên **ca mẫu** (Cấu hình nâng cao) · trên **lịch làm việc** (Sửa lịch, Bước
2) · trên **từng ca đã phân** (sửa trực tiếp). Đổi ở lịch **không tự lan xuống ca đã phân** — phải
vào màn Phân ca bấm *Áp dụng cấu hình chung*, và chỉ làm được khi bảng công đã **lùi về Bước 1**.
Hai FAQ riêng (*"Có chấm công đầy đủ nhưng không có công"*, *"Vì sao … không được ghi nhận công"*) chỉ
để gỡ hậu quả của khoảng này đặt quá hẹp.

### 2.4 Phân ca

- **Thủ công** từng ô · **hàng loạt** (Tạo ca hàng loạt) · **sao chép ca** · **nhập Excel** ·
  **nhập/sửa ca mẫu bằng Excel**.
- **Tự động phân ca theo lịch cố định**, lấy *Ca làm việc hàng tuần* cấu hình ở lịch làm việc. Logic
  (FAQ riêng): sinh **1 năm** kể từ ngày bắt đầu, rồi **mỗi tháng sinh thêm một tháng** để luôn có
  trước một năm; nếu khoảng đó đã có ca thì **xóa và sinh lại**; **phản ứng theo HRM** — nhân sự mới
  thì sinh từ tháng vào làm, HR đổi lịch thủ công hoặc có **bản ghi Phát triển sự nghiệp** hiệu lực
  thì xóa ca từ ngày đó và sinh lại, nhân sự thôi việc thì chỉ phân đến ngày nghỉ. Chỉ **System
  owner + App admin** bật được; người phân ca và quản lý lịch **chỉ xem**.
- **Xuất bản ca** ở **ba mức**: cả bảng · từng nhân sự · từng ca. Ca chưa xuất bản thì nhân sự không
  thấy và **không tính công**.
- **Kiểm xung đột**: phân trùng giờ báo lỗi, kể cả ca qua đêm của ngày hôm trước và **ca ở lịch làm
  việc khác** (FAQ *"Phân ca cho nhân sự nhưng báo xung đột?"* — phải xóa phân ca ở lịch cũ, tick
  *Xóa ca ở các lịch làm việc khác*, và lịch cũ phải đang ở Bước 1).
- **Ghi chú thời gian không sẵn sàng** do nhân viên tự tạo — Base ghi rõ *"chỉ mang tính chất thông
  tin để người phân ca biết, không ảnh hưởng gì đến logic phân ca"*.
- **Kiểm tra đơn nghỉ ngay tại ca**: click vào ca → tab *Đề xuất nghỉ* → các đơn Timeoff **đã duyệt**
  của đúng ca đó, bấm sang được chi tiết ở Base Timeoff.

**Bốn đề xuất về ca do nhân sự tạo** (API xác nhận đủ bốn `metatype`):

| Đề xuất | Việc | Người duyệt (bài *Cài đặt danh sách người duyệt chuyển ca*) |
|---|---|---|
| **Đổi ca** (`swap`) | đổi ca với người khác; hệ thống chỉ hiện những người **không xung đột** | **người nhận ca + danh sách người duyệt**, luồng **song song** |
| **Chuyển ca** (`transfer`) | chuyển cho người khác (*hệ thống lọc user trống ca*) **hoặc chuyển sang lịch làm việc khác** | **người nhận ca + danh sách người duyệt**, song song |
| **Trả ca** (`return`) | trả lại ca đã được phân; duyệt xong **ca thành ca mở** | danh sách người duyệt, song song |
| **Nhận ca** (`claim`) | nhận một ca mở | danh sách người duyệt, song song |

Lưu ý của Base: khi nhân viên tạo các đề xuất này, **chỉ người duyệt nhận thông báo; quản lý lịch làm
việc không nhận, không duyệt và cũng không xem được**.

### 2.5 Bảng công: 4 bước + một quy trình duyệt riêng

**Chu kỳ** (Chu kỳ → Tạo) chứa nhiều **bảng công**, mỗi bảng một lịch làm việc; thêm/bớt lịch được.
Ngày bắt đầu chu kỳ khai ở *Cấu hình chung*: *Ngày bắt đầu · Tháng bắt đầu (Tháng này / Tháng trước) ·
Tuần bắt đầu · Ngày bắt đầu chu kì chấm công* — tức **chu kỳ công không cần trùng tháng dương lịch**.

Bốn bước: **1 Chỉnh sửa lịch làm việc** (sửa ca ngay trong bảng công, *"dữ liệu từ Chu kỳ và bảng Phân
ca đều được kết nối và đồng bộ"*) → **2 Chỉnh sửa thời gian chấm công** → **3 Áp dụng công thức
excel** → **4 Chỉnh sửa số công** (sửa tay từng ca, **nhập dữ liệu điều chỉnh bằng Excel** chọn đúng
các biến cần sửa, **gửi bảng công cho nhân sự**) → **Xong**. Sau khi *Xong*, bảng **khóa, không nhận
dữ liệu Chấm công/Timeoff mới**; phải *Mở khóa* mới sửa được.

**Duyệt bảng công** là một cấu hình riêng (*Cấu hình duyệt bảng công*): tick *Yêu cầu duyệt dữ liệu
công* → **hệ thống chỉ chuyển dữ liệu công và tăng ca sang Payroll khi đề xuất ở trạng thái "Đã
duyệt"**. Khai được **luồng duyệt** (Song song / Lần lượt / Một người duyệt), **thời hạn duyệt**, và
**người duyệt cố định** (duyệt toàn bộ bảng công) hoặc **người duyệt theo điều kiện** (theo từng bảng
công). Người duyệt thao tác **Duyệt / Chuyển tiếp / Từ chối**.

**Gửi bảng công qua email** với mẫu tự thiết kế; **mẫu in bảng công** có biến cột theo ngày
(`${day_1_symbol}`…) và biến tham chiếu (`${day_symbol_definition}`). **Xuất Excel**: dữ liệu công ·
**dữ liệu gốc trong một chu kỳ** · tất cả lịch làm việc trong chu kỳ · **kèm dữ liệu Timeoff** (tick
*Bao gồm loại thông tin nghỉ phép* → ra cả thời gian đăng ký và loại phép) · *xuất dữ liệu đang hiển
thị* (có ký hiệu).

**Ký hiệu bảng công**: 13 ký hiệu hệ thống — `x` đi làm đầy đủ · `x/2` đi làm một phần · `TS` thai
sản · `TN` tai nạn · `L` nghỉ lễ · `L/2` nghỉ lễ một phần · `K` / `1/2K` không lương · `P` / `1/2P`
nghỉ phép · `-` / `-/2` vắng không lý do · `N` nghỉ việc — **sửa được nhưng không xóa được**, cộng ký
hiệu khách tự thêm với **nguồn** là *lý do tạm nghỉ* hoặc *nhóm chính sách Timeoff* (một ký hiệu
nhiều nguồn). Thứ tự ưu tiên khi một ngày thỏa nhiều ký hiệu: *Nghỉ việc → Tạm nghỉ → Timeoff khách
tự định nghĩa → Timeoff mặc định (P, P/2, K, K/2) → Đi làm/Vắng (dựa vào số công)*.

### 2.6 Làm thêm nằm **trong** Schedule (14 bài)

- **Khung giờ làm thêm** (nhiều khung mỗi lịch, **không chồng nhau**): giờ, cờ ca qua đêm (*"không hỗ
  trợ ca qua đêm kéo dài quá 12h trưa hôm sau"*), **Loại làm thêm** = *hưởng lương* / *nghỉ bù* /
  *vừa hưởng lương vừa nghỉ bù*, **hệ số** cho *ngày thường / ngày nghỉ / ngày lễ*, và **công thức
  chuyển đổi giờ làm thêm sang số ngày phép nghỉ bù** (chạy từng ca rồi cộng tổng, sai công thức thì
  báo lỗi khi chuyển sang HRM). Tạo đơn **bắt buộc chọn giờ nằm trong khung**.
- **Mục đích tăng ca** (tối đa 10 nhóm mục đích mỗi khung giờ): mỗi mục đích có **nhóm được phép
  chọn**, **trường tùy chỉnh riêng**, và **hệ số + công thức nghỉ bù riêng**. Thứ tự áp hệ số: *hệ số
  nâng cao của khung giờ → hệ số của mục đích → hệ số của khung giờ*.
- **Giới hạn tăng ca 8 trường** (năm · chu kỳ · tuần · ngày thường · ngày nghỉ · ngày lễ · **tối
  thiểu một đơn** · **tối đa được tính lương một chu kỳ**), khai **toàn hệ thống**, **theo từng lịch
  làm việc**, hoặc **theo khu vực chuyên môn**; để trống/0 = không giới hạn; **chặn khi tạo, nhân
  bản, sửa**, tính gộp cả đơn *đang tạo + chờ duyệt + đã duyệt + đã xác nhận*.
- **Luồng người duyệt 4 loại** (cố định · quản lý trực tiếp · linh động · **theo điều kiện**), biến
  viết điều kiện gồm: *người thực thi · nhóm của người thực thi · người tạo · nhóm của người tạo ·
  **bảng công của người thực thi** · **mục đích tăng ca** · trường tùy chỉnh*.
- **Xác nhận** tách khỏi duyệt: *Yêu cầu xác nhận của quản lý trực tiếp*, **thời hạn xác nhận** (giờ,
  bỏ qua chủ nhật), mốc tính hạn (*từ khi duyệt xong* hay *từ khi kết thúc ca cuối*), và **tự động
  điều chỉnh thời gian tăng ca theo log chấm công** với quy tắc viết sẵn: lấy `max(giờ đăng ký,
  checkin)` cho đầu ca và `max(giờ đăng ký, checkout)` cho cuối ca, *"nếu chỉ có 1 log hoặc không có
  log thì giữ nguyên"*.
- **Khóa duyệt và khóa xác nhận** mỗi thứ hai kiểu: **tự động** (khóa đơn *của ngày hôm trước / tuần
  trước / tháng trước* vào một mốc giờ) hoặc **thủ công** (chọn khoảng ngày **thực thi** đơn + giờ
  khóa). Mở khóa = đặt giờ về 00:00.
- **Ngày nghỉ của hệ thống** khai theo nửa ngày: *ngày không có ca · thứ Bảy 00:00–12:00 · thứ Bảy
  12:00–23:59 · Chủ nhật 00:00–12:00 · Chủ nhật 12:00–23:59* — ca OT bắt đầu trong khung nào thì ăn
  hệ số khung đó.
- **Đơn làm thêm**: tối đa **8 ngày**/đơn, không cần liền nhau, **giới hạn ±2 tháng** kể từ ngày tạo,
  trường tùy chỉnh **8 loại**, người theo dõi, chặn trùng với đơn đã tạo, ký hiệu **OT** trên bảng
  công. Tạo hộ được (owner/app admin tạo hộ cho mọi nhân sự).

### 2.7 Phân quyền theo **từng lịch làm việc**

Ba vai cấu hình ngay trong *Cấu hình lịch làm việc*, không phải quyền toàn hệ thống:

- **Người phân ca** — chỉ phân ca cho nhân sự trong lịch mình được gán.
- **Quản lý của lịch làm việc** — phân ca **và chạy bảng công**: tạo chu kỳ (không xóa được chu kỳ),
  *Done* bảng công, tính toán, thêm/xóa lịch khỏi chu kỳ, xuất dữ liệu, sửa ca, thêm/sửa log chấm
  công, nhập dữ liệu điều chỉnh, gửi bảng công; có công tắc *cho phép quản lý mở khóa*.
- **Người duyệt đề xuất** của lịch — duyệt đổi/chuyển/trả/nhận ca thay quản lý.

FAQ *"Cần một người có thể phân ca nhưng không được thực hiện tính toán công?"* nêu đúng bài toán
tách hai vai này — *"doanh nghiệp dịch vụ hay sản xuất thường thiết lập nhiều lịch làm việc khác nhau
… mỗi lịch có quản lý phân ca riêng nhưng không được tính toán công"*.

### 2.8 Hai vết Base tự khai

- **Nhân sự vào giữa tháng**: FAQ *"Nhân sự vào từ giữa tháng tính lương không đúng"* nêu công thức
  `luongthucnhan = points/standard_points*salary`; nếu chỉ phân ca 12 ngày thực làm thì công chuẩn
  cũng là 12 → lương đủ 100%. **Cách xử lý Base khuyên: vào HRM sửa ngày bắt đầu về đầu tháng, phân
  đủ ca cả tháng, rồi sửa ngày bắt đầu trở lại.** Tức phải nói dối hồ sơ nhân sự để bảng lương đúng.
- **Chuyển bước làm mất dữ liệu sửa tay**: FAQ *"không được ghi nhận công"* và quy trình 4 bước đều
  ghi rằng muốn đổi cấu hình phải **lùi bảng công về Bước 1**, và một nguyên nhân thường gặp là
  *"ở Bước 3 chưa nhấn Lưu lại hoặc chưa Ctrl F5"*.

---

## 3. CloneBase có gì — có khái niệm **ca**, không chỉ giờ vào/ra

Câu hỏi trung tâm của đề bài trả lời được dứt khoát: **có**. `att_shifts` là mẫu ca, `att_schedules`
là phân ca, và `evaluate_day` tính công **theo hình học của ca được phân**, không theo một khung giờ
hành chính cố định.

**`att_shifts`** ([0018_attendance.sql:5](../../crates/platform-core/migrations/0018_attendance.sql#L5)) —
15 cột nghiệp vụ: `code` (duy nhất) · `name` · `start_time` · `end_time` · `break_start` ·
`break_end` · `break_minutes` · **`work_units`** (công quy đổi) · **`late_grace`** · **`early_grace`**
(dung sai phút) · `color` · `is_default` · `active` · `sort_order` · `note`.

**Sáu ca gieo sẵn** ([attendance.rs:86](../../crates/platform-web/src/attendance.rs#L86)): `HC` hành
chính 07:30–17:00 nghỉ 11:30–13:00 (1 công, dẫn Nội quy QĐ 14 Điều 3) · `HCS`/`HCC` nửa ngày (0,5) ·
**`BVN` bảo vệ ngày 06:00–18:00** · **`BVD` bảo vệ đêm 18:00–06:00** · **`BV24` trực 24 giờ (2
công)**. Và `seed_data` **tự dựng nhóm "Tổ Bảo vệ (lịch trực 24/24)"** từ nhân sự
`support_kind = 'guard'` ([attendance.rs:107](../../crates/platform-web/src/attendance.rs#L107)).

**`att_schedules`** ([0018:25](../../crates/platform-core/migrations/0018_attendance.sql#L25)):
`user_id` · `date` · `shift_id` · **`is_off`** · `group_id` · **`status` mặc định `draft`** ·
`published_at` · `published_by` · `note`, với
**`UNIQUE (user_id, date)`** ([0018:31](../../crates/platform-core/migrations/0018_attendance.sql#L31)).

**`att_groups`** ([0018:16](../../crates/platform-core/migrations/0018_attendance.sql#L16)) — nhóm
phân ca, có `manager_id` và cờ **`schedule_only`** (nhóm chỉ để phân ca, không tính công riêng).

**Phân ca** — `PUT /api/attendance/schedule`
([r_core.rs:35](../../crates/platform-web/src/attendance/r_core.rs#L35),
[schedule_put, r_core.rs:824](../../crates/platform-web/src/attendance/r_core.rs#L824)): tối đa
**2.000 ô mỗi lần lưu**, kiểm **thành viên nhóm**, kiểm ca còn hiệu lực, và với **mỗi ô** gọi
`assert_open` (tháng đã chốt bảng công thì chặn) + `assert_schedule_open` (khoảng ngày bị khóa phân
ca thì chặn). Người đã khai *không sẵn sàng* thì trả về **cảnh báo**, không chặn
([r_core.rs:866](../../crates/platform-web/src/attendance/r_core.rs#L866)) — **đúng ngữ nghĩa Base**.
Thêm `POST /schedule/copy-week` (sao chép tuần) và `POST /schedule/publish` (công bố)
([r_core.rs:36](../../crates/platform-web/src/attendance/r_core.rs#L36)).

**Màn phân ca** (`GET /api/attendance/schedule`,
[r_core.rs:777](../../crates/platform-web/src/attendance/r_core.rs#L777)) trả về trong một lượt:
thành viên · các ngày kèm **ngày lễ** và cờ **ngày làm việc** · ô lịch (người không sửa được **chỉ
thấy ô đã `published`**) · ca khả dụng · **đề xuất đổi ca đang chờ** · **khai báo không sẵn sàng**
(lý do **giấu với người không phải quản lý**) · **khóa phân ca** · **ca mở kèm số đã duyệt/đang chờ/
đăng ký của tôi** · `drafts` (số ô chưa công bố) · `locked`.

**Ca mở** — `att_open_shifts` (`group_id`, `date`, `shift_id`, **`slots`**, `status`) +
`att_open_claims` (`status`, `decided_by`, `decision_note`)
([0018:101](../../crates/platform-core/migrations/0018_attendance.sql#L101)). Đăng ký nhận ca
([r_ext.rs:504](../../crates/platform-web/src/attendance/r_ext.rs#L504)) kiểm: ca còn mở · là thành
viên nhóm · **ngày chưa qua** · chưa đăng ký trùng · **chưa có ca cùng ngày** · **chưa khai không sẵn
sàng ngày đó** · tháng chưa chốt · khoảng ngày chưa khóa.

**Đổi ca** — `att_swaps` (`requester_id`, `target_id`, `date`, **`target_date`**, `group_id`,
`reason`, `approver_id`, `decided_by`, `decision_note`)
([0018:70](../../crates/platform-core/migrations/0018_attendance.sql#L70)). Tạo đề xuất
([r_core.rs:1060](../../crates/platform-web/src/attendance/r_core.rs#L1060)) kiểm: không đổi với
chính mình · người kia còn làm việc · **chỉ từ hôm nay trở đi** · mình **phải có ca** ngày đó · lịch
hai người **phải khác nhau** · chưa có đề xuất chờ cùng ngày. **Người duyệt tự suy ra**: quản lý nhóm
chung → nếu không có hoặc trùng người trong cuộc thì `approver_for` → nếu trùng người nhận thì lấy
quản lý của người nhận. Duyệt xong **hoán đổi cả hai ô** và ghi thẳng `status = 'published'`
([r_core.rs:1147](../../crates/platform-web/src/attendance/r_core.rs#L1147)).

**Khóa phân ca** — `att_schedule_locks` (`group_id` hoặc toàn cơ quan, `from_date`, `to_date`,
`reason`) ([0018:114](../../crates/platform-core/migrations/0018_attendance.sql#L114)).

**Động cơ tính công** ([engine.rs](../../crates/platform-web/src/attendance/engine.rs)):
`shift_geometry` ([:136](../../crates/platform-web/src/attendance/engine.rs#L136)) dựng hình học ca,
**ca vắt ngày** cộng 86400 khi `end <= start`, trừ giờ nghỉ giữa ca · `shift_label`
([:163](../../crates/platform-web/src/attendance/engine.rs#L163)) gắn nhãn "(24 giờ)" / "hôm sau" ·
`assign_punches` ([:201](../../crates/platform-web/src/attendance/engine.rs#L201)) ghép từng lần chấm
vào ca theo cửa sổ trước/sau · `evaluate_day`
([:257](../../crates/platform-web/src/attendance/engine.rs#L257)) chia ngày theo **tỷ lệ giờ thật**
(`am_frac`, [:324](../../crates/platform-web/src/attendance/engine.rs#L324)), phủ nghỉ phép theo buổi
hoặc theo giờ, áp `late_grace`/`early_grace` **của ca**, ra 14 trạng thái ngày
([svc.rs:25](../../crates/platform-web/src/attendance/svc.rs#L25)) · `ot_split`
([:770](../../crates/platform-web/src/attendance/engine.rs#L770)) tách giờ làm thêm theo ngày
thường/nghỉ/lễ × ngày/đêm · `symbol_code`
([:638](../../crates/platform-web/src/attendance/engine.rs#L638)) + `symbol_defaults()` với **thứ tự
ưu tiên 15 mức** ([svc.rs:60](../../crates/platform-web/src/attendance/svc.rs#L60)).

**Nối với đánh giá (KPI)** — điều đề bài nghi ngờ, kiểm bằng mã thì **đã nối sẵn**:
`kpi/quarter.rs:606` gọi `attendance::Svc::lateness_violations`
([svc.rs:1149](../../crates/platform-web/src/attendance/svc.rs#L1149)) — hàm này chạy **đúng
`compute_range`**, tức đi qua ca được phân — rồi đổ thành chứng cứ vi phạm với khóa
`attendance:<uid>:<ngày>:<late|early>`, lọc theo **biểu mẫu của từng người**
(`catalog_applies`, [kpi.rs:173](../../crates/platform-web/src/kpi.rs#L173)).

---

## 4. KHÁC BIỆT THẬT

| # | Khác biệt | Base (bằng chứng) | CloneBase (bằng chứng) |
|---|---|---|---|
| 1 | **Nhiều ca một ngày, xếp thứ tự** | `slot` + `thu_tu_ca` trong `shift/list`; cú pháp nhập công `1;1`; *Tạo ca hàng loạt* | **Đúng một ca mỗi người mỗi ngày**: `UNIQUE (user_id, date)` ([0018:31](../../crates/platform-core/migrations/0018_attendance.sql#L31)). Nửa ngày làm bằng **ca riêng** `HCS`/`HCC` |
| 2 | **Công thức tính công do khách viết, ba tầng** (theo ca · làm thêm · theo ngày), có **biến phụ** và **trình mô phỏng** | Bài *Cài đặt công thức tính công*, *Test công thức lịch làm việc*; khóa tự đặt trong `computed` của `daypoint/list` | Động cơ **cứng trong mã**: `evaluate_day` ([engine.rs:257](../../crates/platform-web/src/attendance/engine.rs#L257)). Không có bảng công thức, không có biến khách tự đặt, không có màn test |
| 3 | **Nhiều lịch làm việc song song**, mỗi lịch một công thức, một giới hạn ra vào ca, một chu kỳ, một **Quản lý** riêng | Bài *Cài đặt quản lý của lịch làm việc*, *Cấu hình duyệt bảng công*, *Giới hạn làm thêm theo lịch* | **Một bảng công cho cả cơ quan mỗi tháng**: `att_timesheets.month` UNIQUE ([0018:79](../../crates/platform-core/migrations/0018_attendance.sql#L79)). `att_groups` chỉ để **phân ca** (`schedule_only`, [0018:18](../../crates/platform-core/migrations/0018_attendance.sql#L18)) |
| 4 | **Giới hạn ra vào ca theo TỪNG CA** (4 mốc, 15–100 phút) | `earliest_ci/latest_ci/earliest_co/latest_co` trong `shift/list`, `shift/create` (**bắt buộc**); bài *Sửa giới hạn ra vào ca* | **Một cửa sổ cho cả cơ quan**: `window_before 180` / `window_after 360` **phút** ([svc.rs:94](../../crates/platform-web/src/attendance/svc.rs#L94), dùng ở [svc.rs:668](../../crates/platform-web/src/attendance/svc.rs#L668)) — rộng gấp hàng chục lần và không khai riêng được |
| 5 | **Vai trò · Địa điểm · Loại ca là thuộc tính của từng ca được phân**; vai trò còn mang **quy tắc lương** | `position_id`, `jobsite_id`, `type_id` trong `shift/list`; `position_export.wage_rule`; `position/list`, `jobsite/*`, `shift/type.list` | `att_shifts` **không có** ba cột đó ([0018:5](../../crates/platform-core/migrations/0018_attendance.sql#L5)); `att_locations` là **địa điểm để kiểm GPS khi chấm**, không phải địa điểm của ca ([0018:92](../../crates/platform-core/migrations/0018_attendance.sql#L92)) |
| 6 | **Trường tùy chỉnh cho từng ca** (4 loại) — dùng làm biến viết công thức | `form[]` trong `shift/list`; `custom_{field}` trong `shift/create`; bài *Thêm trường tùy chỉnh cho từng ca* | Không có. `att_schedules` chỉ có `note` |
| 7 | **Ca mẫu là một thực thể** (giờ + nghỉ + công chuẩn + vai trò + địa điểm + loại ca + 4 mốc ra vào ca + lịch áp dụng), nhập/sửa bằng Excel; `v2` **bắt buộc** phân ca bằng ca mẫu | Bài *Cài đặt ca mẫu*, *Nhập/Sửa ca mẫu bằng Excel*; `template_id` trong API | `att_shifts` **là** ca mẫu nhưng chỉ mang giờ + nghỉ + công + dung sai; không gắn vai trò/địa điểm/loại; không nhập Excel |
| 8 | **Tự động phân ca một năm trước**, cuốn theo tháng, **phản ứng theo HRM** (nhân sự mới, đổi lịch, bản ghi Phát triển sự nghiệp, thôi việc) | FAQ *Logic phân ca theo lịch cố định* | Có `POST /schedule/copy-week` ([r_core.rs:36](../../crates/platform-web/src/attendance/r_core.rs#L36)) — **sao chép một tuần, do người bấm**. Không sinh tự động, không theo dõi hồ sơ HRM |
| 9 | **Chu kỳ công lệch tháng dương lịch** (Ngày/Tháng/Tuần bắt đầu) | Bài *Cài đặt ngày bắt đầu chu kì tính công* | Kỳ là **tháng dương lịch**: `att_timesheets.month` TEXT UNIQUE; `month_of(date)` cắt `YYYY-MM` |
| 10 | **Chuyển ca** (cho người khác **hoặc sang lịch làm việc khác**) và **trả ca** (ca thành **ca mở**) do nhân sự tạo | `metatype = transfer / return`; bài *Đề xuất chuyển ca*, *Đề xuất trả ca*, *Mượn nhân sự từ lịch làm việc khác* | Chỉ có **đổi ca hai chiều** (`att_swaps`, [0018:70](../../crates/platform-core/migrations/0018_attendance.sql#L70)) và **ca mở do quản lý tạo** ([0018:101](../../crates/platform-core/migrations/0018_attendance.sql#L101)). Nhân sự **không trả ca** được, và không có khái niệm chuyển người sang nhóm khác |
| 11 | **Người nhận ca phải đồng ý** (luồng song song: người nhận + danh sách người duyệt) | Bài *Cài đặt danh sách người duyệt chuyển ca*: *"Người duyệt: người nhận ca + danh sách người duyệt — Luồng duyệt: song song"* | **Chỉ quản lý duyệt.** `att_swaps` có **một** `approver_id`; người kia chỉ **được báo tin** ([r_core.rs:1123](../../crates/platform-web/src/attendance/r_core.rs#L1123)) |
| 12 | **Vai trò phân quyền theo từng lịch làm việc** (Người phân ca ≠ Quản lý lịch ≠ Người duyệt đề xuất), tách hẳn quyền *phân ca* khỏi quyền *tính công* | Bài *Phân quyền thao tác Schedule* (6 vai), *Cài đặt người phân ca*, FAQ *phân ca nhưng không tính công* | Quyền **toàn cơ quan**: 4 mã `attendance.*` ([attendance.rs:24](../../crates/platform-web/src/attendance.rs#L24)); phạm vi hẹp duy nhất là `att_groups.manager_id`. `attendance.schedule` cho phân ca; tính công là `attendance.manage` — **tách được hai quyền, nhưng không tách theo nhóm** |
| 13 | **Giới hạn tăng ca 8 trường × 3 tầng** (hệ thống / từng lịch / khu vực chuyên môn), có *tối thiểu một đơn* và *tối đa được tính lương một chu kỳ* | Bài *Giới hạn số giờ tăng ca* | **3 trần, toàn cơ quan**: `ot_day_limit 12` · `ot_month_limit 40` · `ot_year_limit 200` ([svc.rs:90](../../crates/platform-web/src/attendance/svc.rs#L90)). Không có trần tuần, không tách theo loại ngày, không có sàn mỗi đơn |
| 14 | **Mục đích tăng ca** — mỗi mục đích có nhóm được chọn, trường tùy chỉnh và **hệ số + công thức nghỉ bù riêng**, 10 mục đích mỗi khung giờ | Bài *Liên kết mục đích tăng ca*; `purpose_id` trong `request/list` | Không có. `att_overtime` có `reason` tự do + `day_type` ([0018:58](../../crates/platform-core/migrations/0018_attendance.sql#L58)) |
| 15 | **Khóa duyệt/khóa xác nhận tăng ca tự động theo chu kỳ** (ngày trước / tuần trước / tháng trước, tại một mốc giờ) | Bài *Cấu hình duyệt*, *Cấu hình xác nhận* | Khóa đi theo **chốt bảng công tháng** (`assert_open`, [svc.rs:527](../../crates/platform-web/src/attendance/svc.rs#L527)) — không đặt mốc giờ, không theo tuần |
| 16 | **Ngày nghỉ khai theo nửa ngày thứ Bảy / Chủ nhật** để áp hệ số tăng ca | Bài *Cấu hình ngày nghỉ của hệ thống* | `Cal::day_type` ([svc.rs:165](../../crates/platform-web/src/attendance/svc.rs#L165)) phân **cả ngày**: lễ / cuối tuần / thường; `holidays.part` có nửa ngày nhưng chỉ cho **ngày lễ**, không cho cuối tuần ([0033:19](../../crates/platform-core/migrations/0033_holidays.sql#L19)) |
| 17 | **Gửi bảng công cho nhân sự qua email** + **mẫu in bảng công** với biến cột theo ngày | Bài *Cách gửi bảng công*, *Thiết lập mẫu in bảng công*, *Cài đặt hiển thị ký hiệu* (`${day_1_symbol}`) | Có **in bảng công** `GET /api/attendance/timesheet/print` ([r_ext.rs:46](../../crates/platform-web/src/attendance/r_ext.rs#L46)) nhưng **không gửi email**; thay bằng **xác nhận trong hệ thống** (`att_confirmations`) |
| 18 | **Sửa số công hàng loạt bằng Excel**, chọn đúng những biến cần sửa | Bài *Chỉnh sửa công hàng loạt bằng file excel*, *Nhập dữ liệu công bằng file excel* | Nhập Excel chỉ cho **log chấm công** (`POST /api/attendance/import`, [r_requests.rs:45](../../crates/platform-web/src/attendance/r_requests.rs#L45)). Sửa công là sửa **ca / bổ sung chấm công**, không sửa thẳng con số |
| 19 | **Hai lớp số công `computed` / `finalized`** trên mỗi ngày và mỗi ca | *Lưu ý* của `daypoint/list` | Một lớp, **tính lúc đọc** (`compute_range`). Ảnh chụp chỉ có khi **chốt tháng** (`att_timesheets.snapshot`, [0018:82](../../crates/platform-core/migrations/0018_attendance.sql#L82)) |
| 20 | **Ca qua đêm giới hạn 12h trưa hôm sau** — Base tự khai | Bài *Cấu hình khung giờ làm thêm* | Ca 24 giờ là ca gieo sẵn (`BV24`, [attendance.rs:92](../../crates/platform-web/src/attendance.rs#L92)); `shift_geometry` không giới hạn độ dài ([engine.rs:140](../../crates/platform-web/src/attendance/engine.rs#L140)) |

### CloneBase có mà Base Schedule (72 bài + 16 endpoint) KHÔNG có

| # | Chức năng | Bằng chứng |
|---|---|---|
| A | **Hệ số và trần tăng ca là LUẬT, không phải tham số**: 150 % ngày thường · 200 % ngày nghỉ · 300 % ngày lễ · phụ cấp đêm 30 % · thêm 20 % khi làm thêm ban đêm vào ngày làm thêm · trần 12 giờ/ngày, 40/tháng, 200/năm | [svc.rs:77–92](../../crates/platform-web/src/attendance/svc.rs#L77). Base để khách tự điền hệ số ở từng khung giờ và từng mục đích — **không gợi ý con số nào** |
| B | **Duyệt bảng công BỐN CẤP CỐ ĐỊNH theo thẩm quyền hành chính** (người lập → trưởng phòng → HC-TH → Giám đốc), có **trả lại kèm lý do** | `APPROVAL_LEVELS` ([svc.rs:43](../../crates/platform-web/src/attendance/svc.rs#L43)); `att_sheet_approvals` ([0018:123](../../crates/platform-core/migrations/0018_attendance.sql#L123)); `return_reason` ([0018:85](../../crates/platform-core/migrations/0018_attendance.sql#L85)). Base cho dựng luồng tùy ý nhưng **không có cấp nào mang nghĩa chức danh** |
| C | **Nhân sự xác nhận bảng công của chính mình trong hệ thống**, có hạn, có đếm số lần nhắc, có phản hồi của HC-TH | `att_confirmations` + `att_confirm_reminders` ([0018:118](../../crates/platform-core/migrations/0018_attendance.sql#L118)); 4 tuyến ([r_ext.rs:41](../../crates/platform-web/src/attendance/r_ext.rs#L41)). Base **gửi email** rồi nhân sự *"phản hồi"* ngoài hệ thống |
| D | **Ghi chú không sẵn sàng CHẶN việc tự đăng ký ca mở** (vẫn chỉ cảnh báo khi quản lý phân) | [r_ext.rs:529](../../crates/platform-web/src/attendance/r_ext.rs#L529). Base ghi rõ ghi chú này *"không ảnh hưởng gì đến logic phân ca"* |
| E | **Lý do khai báo không sẵn sàng bị giấu với người không phải quản lý** | [r_core.rs:805](../../crates/platform-web/src/attendance/r_core.rs#L805) — `see = can_edit \|\| user_id == u.id`, còn lại trả `null` |
| F | **Ca trực 24 giờ gieo sẵn ăn 2 công**, và nhóm "Tổ Bảo vệ" **tự dựng từ `support_kind = 'guard'`** | [attendance.rs:92](../../crates/platform-web/src/attendance.rs#L92), [:107](../../crates/platform-web/src/attendance.rs#L107) |
| G | **Chia nửa ngày theo tỷ lệ giờ thật** (ca 07:30–11:30 / 13:00–17:00 → sáng đúng 4/8), không phải 0,5 cứng | `am_frac` ([engine.rs:324](../../crates/platform-web/src/attendance/engine.rs#L324)) |
| H | **Cờ hạ bậc thi đua tự chảy từ ca được phân sang đánh giá**, lọc theo đúng biểu mẫu của từng người | `lateness_violations` ([svc.rs:1149](../../crates/platform-web/src/attendance/svc.rs#L1149)) → `kpi/quarter.rs:606` → `catalog_applies` ([kpi.rs:173](../../crates/platform-web/src/kpi.rs#L173)); ngưỡng `demoteLate30Times: 5` trong `kpi_data.json` |
| I | **Ngày làm bù** (`kind = makeup`) là một loại ngày trong lịch, tính như ngày thường | [0033_holidays.sql:20](../../crates/platform-core/migrations/0033_holidays.sql#L20) |
| J | **Giờ làm đêm tách riêng** (`night_hours`) theo mốc 22:00–06:00 khai được | `att_overtime.night_hours` ([0018:58](../../crates/platform-core/migrations/0018_attendance.sql#L58)); `night_start`/`night_end` ([svc.rs:82](../../crates/platform-web/src/attendance/svc.rs#L82)) |
| K | **Nghỉ bù có hạn dùng và thu hồi được** | `to_comp_grants.expires_on`, `status = active\|revoked` ([0017_timeoff.sql:73](../../crates/platform-core/migrations/0017_timeoff.sql#L73)) — xem [DOI-CHIEU-OVERTIME-HOURLY.md](DOI-CHIEU-OVERTIME-HOURLY.md) mục B |

---

## 5. Tôi tưởng là thiếu, kiểm lại thì KHÔNG

### 5.0 ⚠️ Đính chính SÁU dòng trong `DOI-CHIEU-CHAM-CONG.md` — tệp của chính tôi, viết sáng nay

Bảng *"CloneBase có mà Base (theo 76 bài + API) KHÔNG có"* ở mục 4 tệp đó có **sáu dòng sai**. Cả sáu
đều sai theo **đúng một kiểu**: tôi đo Checkin + Timesheet + Timeoff rồi viết "Base không có", trong
khi năng lực đó nằm ở **Schedule** — phân hệ tôi chưa mở lúc đó.

| Dòng cũ | Tôi đã viết | Schedule cho thấy | Cái **thật sự** còn là của ta |
|---|---|---|---|
| **A** | *"Làm thêm giờ là một phân hệ con đầy đủ theo đúng BLLĐ"* — liệt kê như thứ Base không có | Base có **khung giờ làm thêm** với hệ số *ngày thường / ngày nghỉ / ngày lễ*, **giới hạn 8 trường × 3 tầng**, **mục đích tăng ca** có hệ số riêng | **Con số là luật, không phải tham số**: 150/200/300 %, trần 12/40/200 (mục A bảng trên). Base có cái khung, không có con số |
| **B** | *"Khai báo giờ làm thêm thực tế rồi xác nhận (đăng ký → duyệt → khai thực tế → xác nhận → thu hồi)"* | Base có **đủ cả năm bước**: *Tự động điều chỉnh thời gian tăng ca* theo log chấm công với quy tắc `max(đăng ký, chấm)` viết sẵn, **người xác nhận riêng**, **thời hạn xác nhận**, và API trả `notes:[approve, confirm, revoke]` + `confirm_sla` + `confirm_deadline` | Chỉ còn khác **ai khai**: Base **tự suy từ log**, ta bắt **người lao động tự khai rồi quản lý đối chiếu** (`actual_*`, `ot_actual_tolerance 15`) |
| **C** | *"Quy đổi giờ làm thêm thành quỹ nghỉ bù có hạn dùng"* | Base có **Loại làm thêm** = *hưởng lương / nghỉ bù / vừa hưởng lương vừa nghỉ bù* và **công thức chuyển giờ OT sang số ngày phép bù**, đẩy sang HRM; API có `is_convert_pto` và trạng thái `converted` | Còn lại đúng **hai chữ "hạn dùng"**: `to_comp_grants.expires_on` + thu hồi (mục K). Phần quy đổi thì **Base có, và còn mềm hơn ta** |
| **D** | *"Duyệt bảng công nhiều cấp"* | Base có **Cấu hình duyệt bảng công**: luồng *Song song / Lần lượt / Một người*, **thời hạn duyệt**, **người duyệt cố định hoặc theo điều kiện**, thao tác *Duyệt / Chuyển tiếp / Từ chối*, và **chỉ chuyển dữ liệu sang Payroll khi "Đã duyệt"**; API có `metatype = point` | **Bốn cấp mang nghĩa chức danh hành chính** (người lập → trưởng phòng → HC-TH → Giám đốc) + **trả lại kèm lý do** (mục B). Base cho dựng luồng, không cho dựng *thẩm quyền* |
| **F** | *"Ca trống cho người đăng ký nhận + báo bận + khóa phân ca"* | Base có cả ba: **ca mở** (`shift/create` với `employee_id = 0`), **đề xuất nhận ca** (`metatype = claim`) sinh ra từ **trả ca** (`return`), **ghi chú không sẵn sàng**, và **khóa phân ca** qua trạng thái bảng công | **Khai báo không sẵn sàng của ta CHẶN việc tự nhận ca**; của Base *"không ảnh hưởng gì đến logic phân ca"* (mục D) |
| **G** | *"Đổi ca giữa hai người có luồng duyệt riêng"* | Base có **bốn** đề xuất về ca, không phải một: `swap`, `transfer`, `return`, `claim` — và **transfer chuyển được sang lịch làm việc khác** | Không còn gì. **Dòng này sai hẳn** — ở đây **Base rộng hơn ta**, và đã thành dòng 10 + 11 ở bảng khác biệt thật |

**Vì sao sáu dòng cùng sai một kiểu:** tệp `DOI-CHIEU-CHAM-CONG.md` kết thúc bằng đúng cảnh báo này —
tôi viết hẳn **"Quy tắc 6: ranh giới app của Base không phải ranh giới nghiệp vụ — đo một app lẻ sẽ
báo thiếu nhầm, cả hai chiều"**, nêu đúng bảy app, **và vẫn để sáu dòng ấy nằm trong bảng**. Biết quy
tắc không bằng **chạy lại bảng kết luận qua quy tắc đó**. Lần sau: viết xong bảng *"ta có mà họ không
có"* thì phải soát từng dòng với câu hỏi *"năng lực này có thể nằm ở app nào khác của họ không?"* —
giống hệt việc phải hỏi *"năng lực này có phải là năng lực lõi khóa theo entity không?"* trước khi
viết về CloneBase.

> **Quy tắc bổ sung, rút từ lần này:**
> **Bảng "ta có mà họ không có" là chỗ dễ sai nhất trong một tài liệu đối chiếu**, vì nó là mệnh đề
> phủ định về một sản phẩm mình chưa đo hết. Mỗi dòng phải dẫn được **bài hoặc endpoint nói rằng họ
> không có**, hoặc phải tự ghi *"theo N bài đã đọc"*. Không dẫn được thì viết thành *"ta có"*, bỏ vế
> *"họ không"*.

### 5.1 Khái niệm "ca" — suýt viết "ta chỉ có giờ vào/ra"

Đề bài hỏi thẳng: *"ta có khái niệm ca không, hay chỉ có giờ vào/ra?"* Nhìn `setting_defaults()` thấy
`window_before`/`window_after` toàn cơ quan, và thấy `att_punches` chỉ có `at`, `kind`, `source`, tôi
gần như trả lời "chỉ có giờ vào/ra, ca là thứ gán thêm".

**Sai.** `shift_geometry` ([engine.rs:136](../../crates/platform-web/src/attendance/engine.rs#L136))
dựng hình học **từ ca được phân**, `assign_punches`
([:201](../../crates/platform-web/src/attendance/engine.rs#L201)) **ghép từng lần chấm vào ca gần
nhất theo `kind` in/out**, và `evaluate_day` lấy `late_grace`/`early_grace` **của ca đó**, không phải
của hệ thống. Không có ca thì ngày ra trạng thái `off`; có ca thì mọi con số — công, muộn, sớm, phủ
phép — đều tính theo giờ của ca. Ca 24 giờ `BV24` ăn **2 công** chính là chứng cứ: nếu chỉ có giờ
vào/ra thì không có chỗ nào để `work_units = 2` tồn tại.

Khác biệt thật vì thế **không phải "có ca hay không"** mà là **mấy ca một ngày** (dòng 1) và **ca
mang bao nhiêu chiều** (dòng 5, 6).

### 5.2 "`att_*` không biết ca nào là ca của ai" — đề bài nói, mã bác bỏ

Đề bài viết: *"muốn chạy đúng mấy luật đó cho người làm ca thì phải biết ca nào là ca của họ, thứ
`att_*` hiện không biết"*, và dặn kiểm lại bằng mã.

**Kiểm rồi: `att_*` biết, và KPI đã nối sẵn.** `att_schedules` mang `(user_id, date, shift_id)` —
đúng ba thứ cần. `kpi/quarter.rs:606` gọi `attendance::Svc::lateness_violations(uid, from, to)`, hàm
này chạy **nguyên `compute_range`** rồi `E::lateness_of(&r.days)`
([svc.rs:1153](../../crates/platform-web/src/attendance/svc.rs#L1153)) — tức **đi qua ca được phân,
dung sai của ca, và nghỉ phép phủ ca**. Kết quả vào sổ vi phạm với khóa
`attendance:<uid>:<ngày>:<late|early>`, mã `tg_muon_tu30` / `tg_muon_duoi30`, lọc qua
`catalog_applies(item, form_code)` nên **người làm ca (biểu mẫu `1B_*`) chỉ nhận mã có phạm vi
`common`/`1B`**. Ngưỡng `demoteLate30Times: 5` nằm trong `kpi_data.json` và chạy ở
`month_flags` ([kpi.rs:409](../../crates/platform-web/src/kpi.rs#L409)).

Và cũng kiểm được phần đề bài nói đúng: **`kpi_data.json` có đủ 6 biểu mẫu** `1A_LD` (lãnh đạo, 14
tiêu chí) · `1A_CM` (chuyên môn, 13) · **`1B_LX` Lái xe** · **`1B_BV` Bảo vệ** · **`1B_TV` Lễ tân,
phục vụ; Tạp vụ** · `1B_KHAC` (mỗi mẫu 1B có 10 tiêu chí), ánh xạ từ `users.support_kind` =
`driver | guard | janitor` ([kpi.rs:161](../../crates/platform-web/src/kpi.rs#L161)), và
`users.support_kind` là cột thật từ migration gốc
([0001_node_core.sql:83](../../crates/platform-core/migrations/0001_node_core.sql#L83)). Luật
`demoteUnpaidDays: 5` và `demoteFlagAbsences: 3` cũng có thật.

**Chỗ hở thật, hẹp hơn nhiều so với lời đề bài:** trong ba bộ đếm hạ bậc, **chỉ `late30` có nguồn tự
động**. `tg_nghi_kp_nua` / `tg_nghi_kp_ngay` (bộ đếm `unpaid`) **phải nhập tay**, dù `evaluate_day`
đã tính sẵn trạng thái `absent` và `units_absent` cho đúng ngày đó. Quét chứng cứ chỉ có **ba nguồn**
(`meetings`, `tasks`, `attendance`-muộn/sớm), xem `"available"` ở
[kpi/quarter.rs:627](../../crates/platform-web/src/kpi/quarter.rs#L627). Đó là **một dòng việc**, ghi
ở mục 7 — không phải "thiếu khái niệm ca".

### 5.3 Ca mở và công bố ca — tưởng là thứ Base mới có

Thấy API Schedule có `published` và `employee_id = 0`, lại nhớ bài *Xuất bản ca làm việc* có **ba
mức**, tôi định viết "ta không có khái niệm ca nháp / ca mở".

**Sai, cả hai đều có.** `att_schedules.status` mặc định **`'draft'`** + `published_at` +
`published_by` ([0018:25](../../crates/platform-core/migrations/0018_attendance.sql#L25)), màn phân
ca trả về `drafts` là số ô chưa công bố, và người không có quyền sửa **chỉ nhìn thấy ô `published`**
([r_core.rs:793](../../crates/platform-web/src/attendance/r_core.rs#L793)). Ca mở là hẳn hai bảng
`att_open_shifts` (có `slots`) + `att_open_claims` với luồng duyệt riêng. Khác biệt thu hẹp còn: Base
công bố được **ba mức** (cả bảng / từng người / từng ca), ta có **một tuyến `publish`**; và ca mở của
Base **sinh ra từ nhân sự trả ca**, của ta **do quản lý tạo** (dòng 10).

### 5.4 Khóa phân ca — tưởng chỉ Base khóa được

Base có *"bảng công đã qua bước phân ca"* chặn sửa, và khóa duyệt theo chu kỳ. Trong `attendance/`
không có route nào tên `lock` ngoài `timesheet/lock`, nên tôi định ghi "ta không khóa phân ca được".

**Sai.** Có **hai lớp khóa**, và `schedule_put` gọi **cả hai cho từng ô**:
`assert_open(date, "phân ca")` — tháng đã `locked`/`approved` thì chặn
([svc.rs:524](../../crates/platform-web/src/attendance/svc.rs#L524)) — và
`assert_schedule_open(date, group_id, …)` đọc `att_schedule_locks`, **khóa theo khoảng ngày tùy ý,
cho một nhóm hoặc cả cơ quan** ([0018:114](../../crates/platform-core/migrations/0018_attendance.sql#L114)).
Đổi ca, đăng ký ca mở cũng gọi đúng hai hàm đó. Ở **đây ta còn linh hoạt hơn Base một bậc**: Base
khóa phân ca **gián tiếp** qua trạng thái bảng công (muốn sửa phải lùi bảng công về Bước 1, kéo theo
mất dữ liệu sửa tay ở bước sau), ta khóa **trực tiếp theo khoảng ngày** mà không đụng bảng công.

### 5.5 Ký hiệu bảng công — tưởng Base mềm hơn hẳn

Base cho **thêm ký hiệu mới** với nguồn là *lý do tạm nghỉ* hoặc *nhóm chính sách Timeoff*, ta chỉ có
9 nhãn trong `SYMBOL_LABELS`. Tưởng là một khoảng cách lớn.

**Hẹp hơn nhiều.** Bảng ký hiệu của ta nằm trong **thiết lập** `attendance.symbols`
([svc.rs:89](../../crates/platform-web/src/attendance/svc.rs#L89)), gieo mặc định bởi
`symbol_defaults()` ([svc.rs:60](../../crates/platform-web/src/attendance/svc.rs#L60)) gồm **bảng mã
theo trạng thái** (`x`, `x/2`, `L`, `V`, `T`, `NN`, `CT`, `P`…) **cộng bảng mã theo loại nghỉ**
(`PN→P`, `OM→Ô`, `TS→TS`, `KL→K`, `CT→CT`, `NB→NB`, `VR→R`, `HT→H`) — tức **đúng cơ chế "ký hiệu gắn
nguồn là nhóm nghỉ phép" của Base**, chỉ là nguồn của ta là **loại nghỉ `to_types`** thay vì nhóm đề
xuất. Và **thứ tự ưu tiên của ta 15 mức**, chi tiết hơn 5 mức của Base. Khác biệt còn lại: Base thêm
được **ký hiệu mới**, ta chỉ **đổi được ký tự** của các mục đã có — và ta **không có ký hiệu `N` nghỉ
việc** (Base lấy từ bản ghi thôi việc HRM).

---

## 6. Hai triết lý

**Base Schedule bán một cái khuôn tính công, và bán nó rất sâu.** Khách tự dựng vai trò, địa điểm,
loại ca, khung giờ, ca mẫu, trường tùy chỉnh của ca, rồi **tự viết ba tầng công thức** biến giờ chấm
công thành số công — có cả trình mô phỏng để thử. Mỗi lịch làm việc là một thế giới riêng: công thức
riêng, giới hạn ra vào ca riêng, chu kỳ riêng, quản lý riêng, luồng duyệt riêng. Hệ quả nhìn thấy
ngay trong API: **không có hợp đồng dữ liệu cho số công** — khóa trả về là tên biến khách tự đặt
(`lich_bep`, `phu_cap_com`). Base **không thể** đổ sẵn chính sách công, vì chính sách công là thứ duy
nhất phân biệt doanh nghiệp này với doanh nghiệp kia.

**CloneBase đổ sẵn chính sách công của một cơ quan, rồi khóa lại.** Sáu ca gieo sẵn kèm trích Nội quy,
ca trực 24 giờ ăn 2 công, hệ số tăng ca 150/200/300 % và trần 12/40/200 giờ theo BLLĐ, bảng công duyệt
bốn cấp mang đúng tên chức danh, nhân sự tự xác nhận bảng công của mình, cờ hạ bậc thi đua chảy thẳng
sang đánh giá theo đúng biểu mẫu 1A/1B. Chỗ Base mềm nhất — công thức tính công — là chỗ ta cứng
nhất, **và đó là lựa chọn đúng**: bảng công của cơ quan là căn cứ pháp lý để trả lương từ ngân sách,
không phải thứ mỗi phòng tự viết công thức.

**Chỗ ta thiếu thật không phải tính năng, mà là CHIỀU.** Base coi một ca là điểm giao của *người × ngày
× thứ tự ca × vai trò × địa điểm × loại ca × trường tùy chỉnh*; ta coi một ca là *người × ngày*. Với
một Ban một trụ sở, một tổ bảo vệ, thì `UNIQUE (user_id, date)` đúng. Nó sẽ sai ngay khi có một người
sáng hành chính chiều trực, hoặc khi phải phân ca theo vị trí làm việc (cổng / sân / nhà xe) — và lúc
đó phải đổi **khóa chính** của `att_schedules`, không phải thêm cột.

---

## 7. Việc tiếp

- [ ] **Nối bộ đếm `unpaid` của KPI vào `evaluate_day`** (mục 5.2) — `absent` / `units_absent` đã có
      sẵn, quét chứng cứ đã có sẵn ba nguồn, thêm nguồn thứ tư là việc nhỏ và **đóng được lỗ hổng
      thật**: hiện `demoteUnpaidDays: 5` phụ thuộc người nhập tay. **Việc đáng làm nhất trong tệp
      này.** Cần quyết trước: nghỉ không phép có cần Giám đốc xác nhận trước khi vào sổ vi phạm không.
- [ ] **Nhiều ca một ngày** (dòng 1) — chưa vướng với Tổ Bảo vệ hiện tại. Ghi nhận rằng khi phát sinh
      thì phải đổi `UNIQUE (user_id, date)` thành `(user_id, date, slot)`, kéo theo `Slot` trong
      `svc.rs:703` và toàn bộ `evaluate_day`. **Không phải việc nhỏ** — đừng hứa là nhỏ.
- [ ] **Giới hạn ra vào ca theo từng ca** (dòng 4) — hiện `window_before 180` / `window_after 360`
      phút là rất rộng, nghĩa là **một lần chấm lúc 04:30 vẫn được ghi nhận cho ca 07:30**. Với ca
      hành chính thì vô hại; với ca trực 24/24 chồng nhau thì sai. Thêm 4 cột vào `att_shifts` và cho
      `assign_punches` ưu tiên cột của ca là đủ.
- [ ] **Người nhận ca phải đồng ý đổi ca** (dòng 11) — hiện chỉ quản lý duyệt, người kia chỉ được báo
      tin. Với cơ quan thì có thể cố ý (quản lý có thẩm quyền điều động), **nhưng phải là quyết định
      ghi ra, không phải mặc định do thiếu**. Hỏi HCTH.
- [ ] **Nhân sự trả ca** (dòng 10) — bổ sung `att_open_shifts` sinh từ đề xuất của nhân sự, thay vì
      chỉ do quản lý tạo. Việc vừa, và hợp với tổ trực.
- [ ] **Vai trò / địa điểm của ca** (dòng 5) — chỉ làm nếu Ban phân trực theo vị trí (cổng, sân, nhà
      xe). Hỏi trước khi làm.
- [ ] **Ngày nghỉ nửa ngày thứ Bảy** (dòng 16) — `holidays.part` đã có nửa ngày cho ngày lễ; mở rộng
      cho cuối tuần là một dòng ở `Cal::day_type`, cần khi Ban áp dụng làm việc sáng thứ Bảy.
- [ ] **Đọc lại bảng phân quyền Schedule** khi có nguồn khác ảnh chụp (giới hạn nêu ở đầu tệp).
- [ ] Trong cụm chấm công, còn **Base Payroll** chưa đối chiếu ở góc *nhận dữ liệu công*
      (`daypoint/list` → Payroll chỉ chạy khi bảng công "Đã duyệt"); đã có
      [DOI-CHIEU-PAYROLL.md](DOI-CHIEU-PAYROLL.md) nhưng đo ở góc công thức lương.
