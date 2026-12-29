# Đối chiếu Đặt chỗ + Cuộc họp (Base Booking / Base Meeting) ↔ CloneBase `booking` · `meetings`

> **Nguồn Base:** 21 bài Base Booking + **16 bài** Base Meeting (skill `base-assistant`,
> `references/modules/base-booking.md`, `base-meeting.md`) — chỉ mục ghi Meeting "~20 bài", đếm
> thực tế trong skill là **16**; API công khai Booking (`booking.base.vn/extapi/v1/*`, 4 endpoint)
> và Meeting (`meeting.base.vn/extapi/v1/*`, 3 endpoint), đọc hết bằng trình duyệt trong app 29/12/2026.
>
> **Nguồn CloneBase:** [`0010_meetings.sql`](../../crates/platform-core/migrations/0010_meetings.sql),
> [`0011_booking.sql`](../../crates/platform-core/migrations/0011_booking.sql),
> [`0601_goi6_hop_dat_cho_viec.sql`](../../crates/platform-core/migrations/0601_goi6_hop_dat_cho_viec.sql);
> `booking.rs` (2478 dòng) + `booking/{extra,overview}.rs`; `meetings.rs` (2636 dòng) +
> `meetings/{ext,extra,goi6,overview,series,series_api}.rs` — **10 180 dòng** cả hai phân hệ.

Đo chung vì hai phân hệ dính nhau ở cả hai bên: Base nối bằng **nút "Đặt phòng họp với Base Booking"**,
CloneBase nối **thẳng ở cơ sở dữ liệu** (phòng họp là `mt_rooms`, `booking` đọc ra làm `kind=room`).

---

## ⚠️ Giới hạn của lần đo này — API hở gần như không có gì

| | Base Booking | Base Meeting |
|---|---|---|
| Số endpoint công khai | **4** | **3** |
| Ghi được không | **Không** — cả 4 chỉ đọc | **Không** — cả 3 chỉ đọc |
| Thân phản hồi mẫu | *"This request doesn't return any response body"* ở **cả 4** | nt, **cả 3** |

Booking: `POST /booking/list` (lọc `group_id`, `resource_id`, `status` ∈ `pending|approved|rejected`,
`start_time`, `end_time`, `page`; giới hạn 1500 bản ghi/trang) · `GET /group/list` · `GET /resource/list`
· **`GET /purpose/list`**.
Meeting: `POST /group/list` · `POST /meeting/list` (lọc `group_id`) · `POST /repeated.meeting/list`.

→ **Không đo được hợp đồng trường dữ liệu của Base** (không có mẫu phản hồi). Mọi câu về Base trong
tài liệu này lấy từ **37 bài hướng dẫn**, không phải từ API. Theo quy tắc 2, API mỏng **không** có
nghĩa sản phẩm mỏng — nhưng ở đây còn ngược lại: **API lộ ra một thực thể mà bài hướng dẫn không
nhấn**, là `purpose` (mục đích sử dụng), và đó hoá ra là khác biệt kiến trúc lớn nhất của phần Booking.

---

## 1. Base Booking có gì

Base Booking **là cái khuôn đặt chỗ**, không phải phần mềm đặt xe:

- **Nhóm tài nguyên** (tên, icon, mô tả) → **tài nguyên** trong nhóm. *"Điền tên tài nguyên và chọn
  các trường thông tin phù hợp với nhu cầu"* — loại tài nguyên do khách tự dựng, không có danh mục
  phòng/xe/thiết bị dựng sẵn. Không xoá được nhóm còn tài nguyên, không xoá được tài nguyên còn đơn;
  thay bằng **"Đóng" tài nguyên**.
- **Mục đích sử dụng là một thực thể riêng** (`Tùy chỉnh → Mục đích`, API `/purpose/list`), và
  **trường tùy chỉnh gắn theo TỪNG MỤC ĐÍCH** — 7 định dạng: văn bản ngắn, số, văn bản nhiều dòng,
  chọn một, chọn nhiều, ngày, **bảng**.
- **Duyệt** ba kiểu: *một người duyệt* · *song song* · *lần lượt* (có thứ tự), người duyệt cố định
  thêm ngoài quản lý tài nguyên; **thời hạn duyệt (SLA)** theo giờ, vào Nhắc việc hằng ngày.
- **Phân quyền bốn lớp theo từng tài nguyên**: quản lý (đúng **1 người**), người theo dõi (chỉ nhận
  thông báo *hoặc* **được duyệt thay quản lý**), nhóm/cá nhân có quyền **xem**, nhóm/cá nhân có quyền
  **đăng ký** (tag `@username` / `@userteam`, tức theo phòng ban/bộ phận).
- **Giới hạn**: *số lượt đăng ký tối đa của mỗi người trong tháng*, *số giờ tối đa của 1 đăng ký*.
- **Đăng ký lặp lại là một thực thể riêng**: lặp theo **tuần và theo tháng**, *"số chu kỳ chạy mỗi
  lần tạo đăng ký lặp lại"*, sinh vào **đầu tuần** hoặc **cuối chu kỳ**, có **force run** (và force
  run được bằng API).
- **Nhân bản đơn đăng ký** (được ở cả trạng thái chờ duyệt / đã duyệt / từ chối).
- **Cài đặt email theo từng loại thư, cho từng tài nguyên** (tích chọn từng loại).
- **Báo cáo** lọc theo nhóm tài nguyên / tài nguyên / trạng thái / **mục đích** / thời gian;
  **xuất dữ liệu** ra tệp.
- **Cho phép tạo công việc con trên Wework từ Booking** (công tắc trong Tùy chỉnh nâng cao).
- Tạo đăng ký **bằng webhook**; in đăng ký qua URL in.

## 2. Base Meeting có gì

- **Nhóm cuộc họp do khách tự tạo** (chỉ Owner / App Admin), dùng để phân loại và để xem **số giờ đã
  tổ chức theo nhóm**.
- **Tạo cuộc họp**: tên, thời gian, địa điểm, người tham dự, **người có quyền ra quyết định**,
  **yêu cầu chuẩn bị trước** (không bắt buộc / bắt buộc tất cả / người được chọn), nhóm meeting, ghi chú.
  Tùy chọn khác: mời khách ngoài · **tóm tắt cuộc họp là bắt buộc** (tag người tổng hợp) · gửi email
  cho người tham dự và khách mời · **cho phép giao việc trên Wework** · **thành viên cần xác nhận tham dự**.
- **Chương trình họp** (nắm nội dung, quy trình, **định lượng thời gian từng phần**).
- **Ghi chú cá nhân** (chỉ mình thấy) và **ghi chú được chia sẻ**.
- **Tổng hợp nội dung cuộc họp**: người được tag viết, tích thông báo qua email, phân quyền xem.
- **Tạo công việc trong cuộc họp** → Wework, cập nhật trạng thái ngược về cuộc họp.
- **Xác nhận tham dự** (hiện avatar + số người tham dự).
- **Mời khách ngoài** bằng email lẻ hoặc **tải tệp Excel 3 cột (STT, Email, Name)**.
- **Cuộc họp lặp lại**: theo tuần (chọn thứ) hoặc theo tháng (chọn ngày), ngày bắt đầu/kết thúc chu
  trình, **ca tự động sinh** (chọn khung giờ quét), sinh *chạy hằng ngày* hoặc *cuối chu kỳ*, force run.
- **Mẫu in tùy chỉnh theo từng nhóm Meeting**: tải tệp `.docx` lên, form **gợi ý các biến** hệ thống,
  in bằng *"In Meeting theo mẫu"*.
- **Liên kết đặt phòng với Base Booking** (nút chuyển sang Booking, phòng đã đặt hiện lại trên cuộc họp).

---

## 3. CloneBase `booking` có gì

**4 bảng gốc** ([0011_booking.sql](../../crates/platform-core/migrations/0011_booking.sql)) +
**6 bảng gói 6** ([0601](../../crates/platform-core/migrations/0601_goi6_hop_dat_cho_viec.sql)).
**25 tuyến** ở [`booking.rs:599`](../../crates/platform-web/src/booking.rs#L599) +
**8 tuyến** ở [`booking/extra.rs:8`](../../crates/platform-web/src/booking/extra.rs#L8).

| Thành phần | Nơi khai báo |
|---|---|
| **Ba loại tài nguyên CỐ ĐỊNH** — `vehicle` Xe công · `equipment` Thiết bị · `room` Phòng họp | [`booking.rs:38`](../../crates/platform-web/src/booking.rs#L38) `KINDS` |
| Danh mục thiết bị dựng sẵn (7 mục: máy chiếu, máy ảnh, thiết bị đo đạc…) | [`booking.rs:48`](../../crates/platform-web/src/booking.rs#L48) `CATEGORIES` |
| Cột riêng của xe: biển số, số chỗ, lái xe, công-tơ-mét | `bk_resources.plate_no/seats/driver_id/odometer` |
| Phòng họp **không nằm trong `bk_resources`** — đọc thẳng từ `mt_rooms` của phân hệ họp | [`booking.rs:384`](../../crates/platform-web/src/booking.rs#L384), `:561` |
| Nhóm tài nguyên + người quản lý nhóm | `bk_groups`, `bk_resource_groups` (0601) |
| **Trường tùy chỉnh theo LOẠI tài nguyên** — 4 định dạng `text|number|date|select`, có bắt buộc | [`booking/extra.rs:21`](../../crates/platform-web/src/booking/extra.rs#L21) `FIELD_TYPES`, `bk_fields`, `bk_field_values` |
| Quy định theo tài nguyên: **lượt/tháng, giờ/lượt, KHOẢNG ĐỆM phút** | `bk_resource_rules`, [`booking.rs:521`](../../crates/platform-web/src/booking.rs#L521) `rule_problem` |
| **Tránh trùng, tính cả khoảng đệm, GỘP đơn đặt + cuộc họp cùng phòng** | [`booking.rs:467`](../../crates/platform-web/src/booking.rs#L467) `conflicts` |
| Thời hạn duyệt (SLA) + dấu vết nhắc | [`booking/extra.rs:125`](../../crates/platform-web/src/booking/extra.rs#L125), `bk_sla_marks` |
| Người theo dõi tài nguyên | `bk_watchers`, `notify_watchers` |
| Nhận – trả: km đầu/cuối, nhiên liệu (%, lít, tiền), người nhận, người trả | `bk_bookings.km_start…fuel_cost` (0011) |
| Đặt **nhiều tài nguyên trong một yêu cầu** + xem trước + duyệt/hủy cả nhóm | `/bookings/batch`, `/batch/preview`, `/group/{approve,cancel}` |
| Đặt lặp lại ngày/tuần có bước lặp và ngày kết thúc | [`booking.rs:1841`](../../crates/platform-web/src/booking.rs#L1841) `occurrences` |
| Nhắc trước giờ dùng **và nhắc TRẢ quá hạn** | [`booking.rs:2326`](../../crates/platform-web/src/booking.rs#L2326) `remind_tick` |
| Báo cáo tháng: giờ dùng, **số km, số lít, tiền xăng**, số người dùng khác nhau, + giờ họp của phòng | [`booking.rs:1498`](../../crates/platform-web/src/booking.rs#L1498) |
| Giao việc từ lượt đặt sang `tasks` | `POST /bookings/{id}/tasks` |

## 4. CloneBase `meetings` có gì

**16 bảng `mt_*`** (0010 + 0601). **16 tuyến** `meetings.rs` + **23** `ext.rs` + **7** `extra.rs`
+ **6** `goi6.rs` + **9** `series_api.rs` = **61 tuyến**.

### 4.1 Giấy mời – biên bản – thông báo kết luận, đúng thể thức nhà nước

[`meetings/extra.rs:12`](../../crates/platform-web/src/meetings/extra.rs#L12) `DOC_TYPES` =
**`invite` Giấy mời · `minutes` Biên bản cuộc họp · `notice` Thông báo kết luận**, mỗi loại có
**số văn bản riêng**: `invite_no`, `minutes_no`, `notice_no` + `notice_date` (0010, khối ALTER cuối).

[`extra.rs:14`](../../crates/platform-web/src/meetings/extra.rs#L14) `PLACEHOLDERS` — **30 biến**,
trong đó `co_quan_chu_quan`, `so_ky_hieu`, `dia_danh_ngay`, `ten_loai`, `trich_yeu`, `tl`,
`chuc_vu_ky`, `nguoi_ky`, `noi_nhan`, và **4 khối lặp**:
`#chuong_trinh`, `#ket_luan`, `#thanh_vien`, `#khach`.

Khối ký dựng sẵn ([`extra.rs:644`](../../crates/platform-web/src/meetings/extra.rs#L644)):
biên bản ký **đôi “THƯ KÝ – CHỦ TRÌ”**; giấy mời/thông báo chọn bằng `signer_mode` ∈ `tl|gd` →
**“TL. GIÁM ĐỐC / TRƯỞNG PHÒNG HÀNH CHÍNH – TỔNG HỢP”** hoặc **“GIÁM ĐỐC”**.
Nơi nhận dựng sẵn theo loại văn bản **và theo loại họp** ([`extra.rs:655`](../../crates/platform-web/src/meetings/extra.rs#L655)):
giao ban tuần → *“Ban Giám đốc (để b/c); Các phòng chuyên môn (để th/h); Lưu: VT, HCTH.”*

### 4.2 Kết luận: quy trình, quyền xem, giao việc

- `mt_conclusions` (nội dung, người thực hiện, hạn, `task_id`) — **kết luận là bản ghi, không phải đoạn văn**.
- Quy trình ([`ext.rs:9`](../../crates/platform-web/src/meetings/ext.rs#L9) `CONCL_STATUS`):
  *Đang tổng hợp → **Chờ chủ trì phê duyệt** → Chủ trì đã phê duyệt*, có **trả lại** và **mở lại**;
  sửa kết luận sau khi duyệt **tự đưa về nháp** ([`ext.rs:760`](../../crates/platform-web/src/meetings/ext.rs#L760)).
- Quyền xem kết luận ba mức `viewers | members | restricted` + danh sách người nhận
  ([`ext.rs:782`](../../crates/platform-web/src/meetings/ext.rs#L782)).
- **Kết luận → việc** ([`meetings.rs:2315`](../../crates/platform-web/src/meetings.rs#L2315) `assign_task`):
  tạo `tasks` với `source_type="meeting"`, `source_id`, mô tả tự dẫn *“Kết luận tại cuộc họp … do … chủ trì”*.
- **Việc tồn từ kỳ trước** ([`goi6.rs:210`](../../crates/platform-web/src/meetings/goi6.rs#L210) `carry_over`):
  kết luận chưa xong của **26 kỳ gần nhất** trong cùng chuỗi, kèm tiến độ việc.

### 4.3 Thành phần, điểm danh, biểu quyết

`mt_members` — vai `chair | secretary | member`; phản hồi `pending|accept|decline` + ghi chú;
**điểm danh** `present|late|absent` + `late_minutes` + **`excused`** (vắng có lý do) + người và giờ điểm danh.
Ngưỡng muộn **15 phút theo QĐ 09/QĐ-BQLDA-HCTH Điều 4 1.a(iii)**, đổi bằng thiết lập
`meetings.late_threshold_minutes` — **không sửa mã**
([`meetings.rs:45`](../../crates/platform-web/src/meetings.rs#L45)).
`mt_polls`/`mt_poll_votes`/`mt_poll_voters` — biểu quyết nhiều lựa chọn, **kín**, mở/đóng/mở lại, xuất kết quả.

### 4.4 Chuỗi họp lặp lại — động cơ đầy đủ

[`series.rs`](../../crates/platform-web/src/meetings/series.rs) + [`series_api.rs`](../../crates/platform-web/src/meetings/series_api.rs) (2187 dòng):
`daily|weekly|monthly` × **bước lặp** × `weekdays` × **`nth` tuần thứ N (kể cả −1 = tuần cuối)** ×
kết thúc `never|until|count` × **`skip_holidays` đọc bảng `holidays` thật**; chân trời **56 ngày**;
tạm dừng / tiếp tục / kết thúc chuỗi; **“lần này và các lần sau”**; `mt_series_issues` **ghi nhận và
chữa trùng phòng** của từng kỳ sinh ra; mời theo **vai trong chuỗi**
([`series.rs:11`](../../crates/platform-web/src/meetings/series.rs#L11) `SERIES_ROLES`: Ban Giám đốc,
Trưởng/Phó phòng, Tổ chức – Nhân sự, Văn thư).

### 4.5 Phần còn lại

Chương trình họp là thực thể (`mt_agenda_items`: người trình bày, **thời lượng**, sắp lại thứ tự) ·
chuẩn bị trước **gắn theo từng mục chương trình**, có hạn và trạng thái (`mt_prep_items`) ·
ghi chú `private|shared` (`mt_notes`) · khách mời có **đơn vị và chức vụ**, trạng thái gửi thư
(`mt_guests`) · **lịch công tác tuần cơ quan** (`in_week_schedule`, quyền `meetings.fixed_schedule`,
`GET /api/meetings/week`) · **lưới rảnh/bận** gộp cả đơn nghỉ đã duyệt và **gộp khoảng để không lộ
ranh giới từng cuộc** ([`goi6.rs:33`](../../crates/platform-web/src/meetings/goi6.rs#L33) `merge_spans`) ·
xuất **`.ics`** · **điều hành họp trực tiếp** (`mt_live`: đang ở mục nào của chương trình) + đường dẫn
họp trực tuyến + người dự từ xa (`mt_online`, `mt_remote`) · thống kê **tỷ lệ tham dự theo người và
theo phòng** + **việc sau họp đúng hạn / quá hạn**, xuất xlsx 4 sheet
([`extra.rs:374`](../../crates/platform-web/src/meetings/extra.rs#L374)).

---

## 5. KHÁC BIỆT THẬT

### 5.1 Base có, CloneBase KHÔNG có — **Booking**

| # | Thiếu | Base (bằng chứng) | CloneBase (bằng chứng) |
|---|---|---|---|
| 1 | **Loại tài nguyên do khách tự dựng** | *"Điền tên tài nguyên và chọn các trường thông tin phù hợp với nhu cầu"*; nhóm tài nguyên tự do | `KINDS` **cố định 3 loại**, biên dịch sẵn — [`booking.rs:38`](../../crates/platform-web/src/booking.rs#L38). Thêm loại thứ tư = sửa mã |
| 2 | **Mục đích sử dụng là thực thể, trường tùy chỉnh theo MỤC ĐÍCH** | `GET /purpose/list`; *"Thiết lập trường tùy chỉnh cho từng mục đích sử dụng tài nguyên"* | Mục đích chỉ là **tiêu đề tự do** (`title`, nhãn *"Mục đích sử dụng"*, [`booking.rs:1946`](../../crates/platform-web/src/booking.rs#L1946)); `bk_fields.kind` khoá theo **loại tài nguyên** → tối đa **3 bộ trường** |
| 3 | **Ba kiểu duyệt + nhiều người duyệt** | *"Một người duyệt" / "Song song" / "Lần lượt"*, người duyệt cố định thêm | **Một người duyệt**: `booking.manage` ∪ quản lý tài nguyên ∪ quản lý nhóm — [`booking.rs:426`](../../crates/platform-web/src/booking.rs#L426) `is_approver_of` |
| 4 | **Người theo dõi được duyệt thay** | *"Cho phép người theo dõi có quyền duyệt đăng kí thay cho quản lí tài nguyên"* | `bk_watchers` **chỉ để báo tin** — `notify_watchers`, không vào `is_approver_of` |
| 5 | **Quyền XEM / ĐĂNG KÝ theo phòng ban cho TỪNG tài nguyên** | *"Nhóm người có quyền xem tài nguyên này"*, *"…có quyền đăng ký tài nguyên này"* (tag `@userteam`) | Không có bảng ACL theo tài nguyên; quyền đặt là quyền chung của phân hệ |
| 6 | **Đăng ký lặp lại là thực thể** (sửa / tạm dừng / force run / lặp **theo tháng**) | *"Tạo đăng kí lặp lại"*, *"số chu kỳ chạy mỗi lần"*, force run (có cả API) | Chỉ `group_id` + `repeat_text` trên từng đơn; `occurrences` sinh **một lần** tới ngày kết thúc, **chỉ `daily`/`weekly`** — [`booking.rs:1851`](../../crates/platform-web/src/booking.rs#L1851) |
| 7 | **Nhân bản đơn đăng ký** | *"Booking: Nhân bản booking"* (kể cả đơn đã duyệt / bị từ chối) | Không có tuyến nhân bản (`batch` là việc khác: nhiều tài nguyên cùng lúc) |
| 8 | **Cài đặt email theo từng loại thư, từng tài nguyên** | *"Cách thiết lập email thông báo khi đăng ký tài nguyên"* — tích từng loại | Chỉ bật/tắt chung `booking.rooms_require_approval`; thông báo đi theo mã, không chọn được loại thư |
| 9 | **Báo cáo theo mục đích** | Bộ lọc báo cáo có **Mục đích** | Báo cáo lọc theo loại/tài nguyên/tháng, **không có chiều mục đích** — [`booking.rs:1498`](../../crates/platform-web/src/booking.rs#L1498) |
| 10 | **Trường tùy chỉnh dạng bảng và chọn-nhiều** | 7 định dạng, có *Table* và *Dropdown multiple* | 4 định dạng — [`booking/extra.rs:21`](../../crates/platform-web/src/booking/extra.rs#L21) |

### 5.2 Base có, CloneBase KHÔNG có — **Meeting**

| # | Thiếu | Base (bằng chứng) | CloneBase (bằng chứng) |
|---|---|---|---|
| 11 | **Nhóm cuộc họp do khách tự tạo** | *"Thiết lập nhóm cuộc họp và mục đích"*, `POST /group/list` | `KINDS` **cố định 7 loại** của một cơ quan nhà nước — [`meetings.rs:52`](../../crates/platform-web/src/meetings.rs#L52). Cơ quan khác muốn nhóm riêng phải sửa mã |
| 12 | **Mẫu in gắn theo nhóm khách tự đặt** | *"Tạo mẫu in tùy chỉnh trong 1 nhóm Meeting"* | `mt_doc_templates.meeting_kind` khoá vào `KINDS` cố định — nên mẫu in co giãn được tới đâu thì `KINDS` tới đó |
| 13 | **Mời khách bằng tệp Excel** | Tải tệp 3 cột *STT / Email / Name* | `guests_add` nhận **danh sách JSON** (≤200 dòng) — [`ext.rs:926`](../../crates/platform-web/src/meetings/ext.rs#L926); việc đọc tệp nằm ở giao diện |
| 14 | **Gửi thư mời khách chạy được ngay** | Tích *"Gửi email cho người tham dự và khách mời"* là xong | **VẪN Ở NODE**, cần SMTP — ghi chú đầu [`meetings/extra.rs:5`](../../crates/platform-web/src/meetings/extra.rs#L5) |
| 15 | **Nhắc lịch họp** | Cuộc họp vào Nhắc việc hằng ngày | Cột `reminded_at` có, nhưng **tác vụ nhắc của `meetings` vẫn do bộ lập lịch Node chạy** — ghi chú đầu [`series_api.rs:3`](../../crates/platform-web/src/meetings/series_api.rs#L3). (`booking` thì đã có `remind_tick` trong Rust.) |

### 5.3 CloneBase có, Base (theo 37 bài) KHÔNG có — **Booking**

| # | Chức năng | Bằng chứng |
|---|---|---|
| A | **Tránh trùng GIỮA đặt phòng và cuộc họp** — một phòng, hai phân hệ, một lịch | [`booking.rs:482`](../../crates/platform-web/src/booking.rs#L482): truy `mt_meetings.room_id` cùng lúc với `bk_bookings`. Base chỉ **liên kết thủ công** bằng nút sang Booking |
| B | **Không lộ cuộc họp người dùng không được xem** khi báo trùng | [`booking.rs:494`](../../crates/platform-web/src/booking.rs#L494) `meeting_title_for` → *"Cuộc họp (đã đặt phòng)"* |
| C | **Khoảng đệm giữa hai lượt** (phút) | `bk_resource_rules.buffer_min`; Base chỉ có lượt/tháng và giờ/lượt |
| D | **Nhận – trả tài nguyên**: km đầu/cuối, nhiên liệu %, lít, tiền, người nhận, người trả, ghi chú | `bk_bookings.picked_up_at…fuel_cost` (0011); `/pickup`, `/return` |
| E | **Đổi tài nguyên cho đơn đã duyệt**, kiểm trùng lại trước khi đổi | `/bookings/{id}/change-resource`, [`booking.rs:1226`](../../crates/platform-web/src/booking.rs#L1226) |
| F | **Đặt nhiều tài nguyên trong MỘT yêu cầu**, xem trước từng lượt, duyệt/hủy cả nhóm, tự chặn các lượt đè nhau | `/batch/preview`, `/group/approve`, [`booking.rs:2060`](../../crates/platform-web/src/booking.rs#L2060) |
| G | **Nhắc TRẢ tài nguyên quá hạn** (cờ riêng chống gửi trùng) | `return_reminded_at`, [`booking.rs:2326`](../../crates/platform-web/src/booking.rs#L2326) |
| H | **Lái xe là một vai** được xem đơn dù không phải người đăng ký | `bk_resources.driver_id`, [`booking.rs:1182`](../../crates/platform-web/src/booking.rs#L1182) |
| I | **Báo cáo km, lít xăng, tiền xăng, số người dùng khác nhau** | [`booking.rs:1523`](../../crates/platform-web/src/booking.rs#L1523) |

### 5.4 CloneBase có, Base (theo 37 bài) KHÔNG có — **Meeting**

| # | Chức năng | Bằng chứng |
|---|---|---|
| J | **Số giấy mời / số biên bản / số thông báo kết luận** + ngày thông báo | `invite_no`, `minutes_no`, `notice_no`, `notice_date` (0010). Base in theo mẫu nhưng **không quản lý số văn bản** |
| K | **Ba mẫu văn bản dựng sẵn đúng thể thức**, 30 biến + 4 khối lặp | [`extra.rs:12`](../../crates/platform-web/src/meetings/extra.rs#L12)–`:18` |
| L | **Khối ký theo thẩm quyền**: biên bản ký đôi THƯ KÝ – CHỦ TRÌ; giấy mời/thông báo chọn **TL. GIÁM ĐỐC** hay **GIÁM ĐỐC** | `signer_mode` ∈ `tl|gd`, [`extra.rs:644`](../../crates/platform-web/src/meetings/extra.rs#L644) |
| M | **Nơi nhận dựng sẵn** theo loại văn bản **và loại họp** (*"Lưu: VT, HCTH."*) | [`extra.rs:655`](../../crates/platform-web/src/meetings/extra.rs#L655) |
| N | **THƯ KÝ là một vai thật**, có quyền quản lý cuộc họp | `mt_meetings.secretary_id`; `can_manage_pure` nhận cả thư ký — [`meetings.rs:152`](../../crates/platform-web/src/meetings.rs#L152) |
| O | **Quy trình phê duyệt kết luận**: trình → chủ trì duyệt → trả lại → mở lại; sửa sau khi duyệt **tự về nháp** | [`ext.rs:9`](../../crates/platform-web/src/meetings/ext.rs#L9), `:760`. Base chỉ có "tóm tắt" rồi phân quyền xem |
| P | **Kết luận là bản ghi có người thực hiện và hạn**, giao thẳng sang `tasks` giữ nguồn | `mt_conclusions`, [`meetings.rs:2315`](../../crates/platform-web/src/meetings.rs#L2315) |
| Q | **Việc tồn từ kỳ trước** của chuỗi họp (26 kỳ, kèm tiến độ) | [`goi6.rs:210`](../../crates/platform-web/src/meetings/goi6.rs#L210) |
| R | **Điểm danh thật**: có mặt / đến muộn (ngưỡng theo quy chế) / vắng, **vắng có lý do**, ai điểm danh, lúc nào | `mt_members.attendance…checked_at`; [`meetings.rs:45`](../../crates/platform-web/src/meetings.rs#L45). Base chỉ có **xác nhận tham dự trước** |
| S | **Biểu quyết trong cuộc họp**, nhiều lựa chọn, **kín**, mở/đóng/mở lại, xuất kết quả | `mt_polls`, `/polls/{pid}/export` |
| T | **Động cơ lặp đầy đủ**: bước lặp, *thứ N của tháng* (kể cả tuần cuối), kết thúc theo ngày/số lần, **bỏ ngày lễ từ bảng `holidays`** | [`series.rs:20`](../../crates/platform-web/src/meetings/series.rs#L20) `Rule`. Base chỉ chọn thứ trong tuần / ngày trong tháng |
| U | **Chuỗi tạm dừng / tiếp tục / kết thúc, "lần này và các lần sau", tự ghi nhận và chữa trùng phòng từng kỳ** | `mt_series.paused_at…end_reason`, `mt_series_issues` |
| V | **Mời theo VAI trong chuỗi** (Ban Giám đốc, Trưởng/Phó phòng, Tổ chức–Nhân sự, Văn thư) | [`series.rs:11`](../../crates/platform-web/src/meetings/series.rs#L11) `SERIES_ROLES` |
| W | **Lịch công tác tuần của cơ quan** — cuộc họp đưa vào lịch tuần thì ai cũng xem được | `in_week_schedule`, quyền `meetings.fixed_schedule`, `GET /api/meetings/week` |
| X | **Lưới rảnh/bận** gộp cả **đơn nghỉ phép đã duyệt**, gộp khoảng để **không lộ số cuộc họp** | [`goi6.rs:33`](../../crates/platform-web/src/meetings/goi6.rs#L33), `leave_span` |
| Y | **Xuất `.ics`** | `GET /api/meetings/{id}/ics` |
| Z | **Điều hành họp trực tiếp** (đang ở mục nào của chương trình), đường dẫn họp trực tuyến, người dự từ xa | `mt_live`, `mt_online`, `mt_remote` (0601) |
| AA | **Thống kê tỷ lệ tham dự theo người và theo phòng + việc sau họp đúng hạn/quá hạn**, xlsx 4 sheet | [`extra.rs:398`](../../crates/platform-web/src/meetings/extra.rs#L398). Base chỉ có *"số giờ đã tổ chức theo nhóm"* |
| AB | **Chuẩn bị trước gắn theo TỪNG MỤC chương trình**, có hạn và trạng thái | `mt_prep_items.agenda_item_id`. Base chỉ tag người phải chuẩn bị cho cả cuộc họp |

---

## 6. Tôi tưởng là thiếu, kiểm lại thì KHÔNG

Theo **dạng riêng của quy tắc 3**: hỏi *"N có phải năng lực lõi khoá theo thực thể không?"* trước khi
viết "thiếu". Mười mục dưới đây đều đã **suýt** vào bảng khác biệt.

| # | Tôi định viết | Thực tế |
|---|---|---|
| 1 | *"`meetings` không có mẫu in, Base thì có"* | **3 mẫu**, 30 biến, 4 khối lặp — [`extra.rs:12`](../../crates/platform-web/src/meetings/extra.rs#L12); dựng bằng `docx_template.rs` dùng chung, tải mẫu `.docx` lên được (`POST /templates`) |
| 2 | *"Đặt chỗ và cuộc họp không có bình luận"* | `core_comments.rs:29`, `:32` — `NATIVE` **có cả `booking` và `meeting`** |
| 3 | *"Cuộc họp không đính được tài liệu"* | [`core_files/rules.rs:40`](../../crates/platform-web/src/core_files/rules.rs#L40): `meeting`, `meeting_template`, **`meeting_minutes`**; `:28` có `booking` |
| 4 | *"Không có ghi chú cá nhân / ghi chú chia sẻ như Base"* | `mt_notes.scope` = `private|shared`, ba tuyến `/my-note`, `/notes` |
| 5 | *"`booking` không có trường tùy chỉnh"* | `bk_fields` + `bk_field_values` (0601), kiểm giá trị ở [`booking/extra.rs:36`](../../crates/platform-web/src/booking/extra.rs#L36) `check_custom` |
| 6 | *"`booking` không có thời hạn duyệt (SLA)"* | [`booking/extra.rs:125`](../../crates/platform-web/src/booking/extra.rs#L125) `sla_hours`, `sla_due`, `sla_tick`, bảng `bk_sla_marks` |
| 7 | *"`booking` không có nhóm tài nguyên"* | `bk_groups`, `bk_resource_groups`, **và người quản lý nhóm cũng là người duyệt** (`group_managers`) |
| 8 | *"`booking` không có người theo dõi tài nguyên"* | `bk_watchers` + `notify_watchers` (chỉ báo tin — xem khác biệt #4) |
| 9 | *"Không giao việc được từ lượt đặt chỗ"* | `POST /api/booking/bookings/{id}/tasks`, [`booking/extra.rs:17`](../../crates/platform-web/src/booking/extra.rs#L17) |
| 10 | *"Phân hệ đặt chỗ không biết gì về phòng họp"* | [`booking.rs:384`](../../crates/platform-web/src/booking.rs#L384): `mt_rooms` được đọc ra thành `kind=room`, **có cả sức chứa (`capacity`) và tiện nghi (`equipment`)** |

**Một điểm soi trong đề bài mà câu trả lời là "có, nhưng ở chỗ khác":** *sức chứa và tiện nghi*.
Không nằm ở `bk_resources` mà ở `mt_rooms.capacity` / `mt_rooms.equipment` (0010) — tìm trong
`booking` thì ra "không có".

---

## 7. Điều quan trọng nhất rút ra

Hai phân hệ này cho thấy **cùng một đường chia** đã thấy ở `payroll`, nhưng rõ hơn vì ở đây nó nằm
ngay trong **kiểu dữ liệu**:

> Base để **loại** mở (`group` + `resource` + `purpose` khách tự dựng, nhóm cuộc họp khách tự tạo)
> và để **nội dung** trống. CloneBase khoá **loại** lại (`KINDS` 3 loại tài nguyên, 7 loại cuộc họp)
> và **đổ đầy nội dung của một ngành**: số giấy mời, vai chủ trì – thư ký, quy trình chủ trì phê duyệt
> kết luận, khối ký TL. GIÁM ĐỐC, nơi nhận "Lưu: VT, HCTH.", điểm danh theo quy chế, km và xăng xe công.

Chỗ **đáng bán cho cơ quan khác** chính là mục 5.4: Base in được một tờ giấy theo mẫu khách tự vẽ,
nhưng **không biết tờ giấy đó là giấy mời có số**, không biết **ai được ký thay**, không biết **kết
luận của người chủ trì là một việc được giao có hạn**. Ba thứ đó không phải tính năng — là **thể thức
và thẩm quyền**, và cơ quan nào cũng cần.

Chỗ **đáng vay của Base** là mục 5.1–5.2, và nó cũng chỉ là một câu: **cho khách tự khai báo loại**.
Đáng chú ý là ta **đã có sẵn gần hết công cụ dựng** — `bk_fields` (trường tùy chỉnh), `bk_groups`
(nhóm), `mt_doc_templates` (mẫu in tải lên), `mt_series` (động cơ lặp đầy đủ hơn Base). Thiếu đúng
**một tầng khai báo loại** để các công cụ ấy khỏi phải khoá vào hằng số biên dịch sẵn.

---

## 8. Việc tiếp (ghi nhận, chưa làm)

- [ ] **`purpose` thành thực thể của `booking`** + trường tùy chỉnh khoá theo mục đích (thay vì theo
      `kind`) + **chiều "mục đích" trong báo cáo**. Đây là khác biệt kiến trúc lớn nhất của phần Booking,
      và Base công bố nó ngay trên API (`/purpose/list`).
- [ ] **Nhiều người duyệt + ba kiểu duyệt** (một người / song song / lần lượt) cho `booking`; cho
      **người theo dõi được duyệt thay**. Chạm `is_approver_of` → phải có phép thử trước khi sửa.
- [ ] **ACL xem / đăng ký theo phòng ban cho từng tài nguyên** — hiện quyền đặt là quyền chung phân hệ.
- [ ] **Đăng ký lặp lại thành thực thể** (sửa, tạm dừng, force run) **và lặp theo tháng**. Động cơ đã
      có sẵn ở `meetings/series.rs` (đầy đủ hơn Base) — việc là **bê sang `booking`**, không phải viết mới.
- [ ] **Tầng khai báo loại**: cho khách tự thêm loại tài nguyên và nhóm cuộc họp, giữ `KINDS` hiện tại
      làm bộ mặc định của ngành. Mở được cái này thì các mục 1, 11, 12 đóng cùng lúc.
- [ ] **"Triệu tập bắt buộc" vs "mời dự"** trên `mt_members` — quy chế làm việc phân biệt hai thành
      phần này, hiện ta chỉ có vai `member` và khách ngoài `mt_guests`; thành phần đang in ra từ
      `participants_text` tự do.
- [ ] **Nhắc lịch họp và gửi thư mời khách** còn nằm ở Node (cần SMTP) — xem ghi chú đầu
      `meetings/extra.rs` và `series_api.rs`.
- [ ] **Nhân bản một lượt đặt** (Base có, rẻ) và **cài đặt loại thư theo từng tài nguyên** (Base có, không rẻ).
- [ ] Trường tùy chỉnh dạng **bảng** và **chọn nhiều** cho `booking` — Base có 7 định dạng, ta 4.
