# Đo lại 135 dòng "Cần máy chủ" ở mức ưu tiên Vừa / Thấp — 31/12/2026

> Ở mức **Cao**, cột *"Cần máy chủ"* sai **10/11 lần**. Tệp này đo nốt **135 dòng còn lại**
> (Vừa 69, Thấp 64) để biết cột đó có sai đều như vậy không.
>
> **Cách đo** (đúng cách đã ghi trong `MAU-THUAN-GIUA-CAC-BAN-DOI-CHIEU.md`): với mỗi phân hệ, liệt
> kê **toàn bộ tuyến thật** ở **cả Node lẫn Rust** một lần, rồi đối chiếu từng dòng — không grep tên
> tính năng, không đọc chú thích đầu tệp thay cho mã.
>
> ⚠️ **Kết quả sớm đã lật ngược giả định của chính tôi:** các dòng Vừa/Thấp **chính xác hơn hẳn** các
> dòng Cao. **Đừng đem tỉ lệ 10/11 của mức Cao áp cho mức này.**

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
| 473 | Đăng nhập một lần (SSO) / liên kết định danh thành phố | Không có `oidc` / `saml` / `sso` ở đâu trong `platform-web` | ❌ **bảng đúng** |
| 474 | Chính sách mật khẩu cấu hình được (độ dài, hạn đổi, cấm dùng lại) | Không có tham số cấu hình nào; luật cố định trong mã | ❌ **bảng đúng** |
| 475 | Nhật ký thao tác nhạy cảm **có kết quả 200/403** | `audit_logs` (`server/core/schema.js:65`) **không có cột kết quả**: chỉ `action, entity, entity_id, summary, data, ip` | ❌ **bảng đúng** |
| 476 | Command Palette `Ctrl+K` + bảng phím tắt | Tìm kiếm toàn cục đã có ở máy chủ; phần còn thiếu nằm **hoàn toàn ở giao diện** | 🖥️ **xếp nhầm cột** |
| 477 | Chỉ báo trạng thái kết nối SSE + xử lý nhanh trên thẻ thông báo | SSE do Node giữ (CHỪA WAVE 8.4); chỉ báo và nút xử lý nhanh là **việc giao diện** | 🖥️ **xếp nhầm cột** |
| 569 | Giới hạn truy cập theo dải IP | Có cơ chế nhưng **chỉ cho chấm công**: `attendance/engine.rs:865 ip_allowed`, `attendance/r_core.rs:274,314`. **Không** áp cho đăng nhập hệ thống | ⚠️ **đúng một phần** — cơ chế có sẵn, chỉ chưa dùng ở tầng đăng nhập |
| 570 | Lọc thông báo "Quan trọng – cần xác nhận đã đọc" | Không có `must_read` / `confirm_read` / `acknowledge` ở `news` cả Node lẫn Rust | ❌ **bảng đúng** |
| 571 | Xem trước tác động trước khi lưu phân quyền | Không có tuyến nào trả thử tác động | ❌ **bảng đúng** |
| 572 | Sổ **mời / tự đăng ký tài khoản khách** qua liên kết có hạn | **CÓ ĐỦ**: `invites.rs` — `GET/POST /api/admin/invites`, `DELETE /api/admin/invites/{id}`, `POST /api/public/invite/accept`; liên kết **dùng một lần**, người được mời tự đặt tên đăng nhập và mật khẩu, phân hệ + hạn tài khoản do người mời định sẵn | ✅ **bảng sai** |

**Tạm kết `admin`:** 5 đúng · 1 sai · 1 đúng một phần · 2 xếp nhầm cột.

---

## `payroll` — 9 dòng (5 Vừa, 4 Thấp)

| Dòng | Mục | Đo được | Kết luận |
|---:|---|---|---|
| 527 | Đồng bộ **hai chiều** lương ↔ hồ sơ nhân sự | Không có câu lệnh ghi ngược nào vào `hrm_profiles` từ `payroll` | ❌ **bảng đúng** |
| 528 | Phiếu lương **xuất thẳng PDF** | **CÓ**: `GET /api/payroll/slips/{pid}/pdf` (`payroll.rs:329` → `payroll/r_main.rs:1012`), trả `application/pdf` dạng tệp đính kèm; có cả phép kiểm `so_tren_pdf_giong_man_hinh` (`r_main.rs:1376`) | ✅ **bảng sai** |
| 529 | **Xác thực lại** trước khi mở phiếu lương của tôi | **CÓ**: cả một module `payroll/reauth` — `GET/POST/PUT /api/payroll/reauth` (`payroll.rs:327`), và `reauth::require` được gọi trước khi trả dữ liệu (`payroll/r_extra.rs:105`) | ✅ **bảng sai** |
| 530 | Che mặc định trường nhạy cảm, bấm mới hiện | Chính ghi chú của dòng đã nói rõ: che hiển thị là **việc giao diện**, không thay cho kiểm quyền | 🖥️ **xếp nhầm cột** |
| 531 | Bố cục riêng cho màn hình ≤ 768px | Hoàn toàn là việc giao diện | 🖥️ **xếp nhầm cột** |
| 615 | Chính sách thuế **riêng từng nhân sự** | Không có; một biểu thuế chung theo ngày áp dụng | ❌ **bảng đúng** |
| 616 | Nguồn dữ liệu từ **lịch ca / làm theo giờ** | `ATT_FIELDS` (`payroll/sources.js:17`) có 11 trường, **toàn mức ngày công / giờ làm thêm**; không có mức từng ca, không có lương theo giờ | ❌ **bảng đúng** (nhưng Phase 10 xếp SAI CỠ: lịch ca và cầu nối đã có, chỉ thiếu trường nguồn) |
| 617 | Mẫu in bảng lương bằng tệp Word / Excel **tự thiết kế** | Có xuất `.xlsx` cố định (`r_main.rs:767 want_xlsx`), **không** có mẫu do người dùng tự thiết kế | ⚠️ **đúng một phần** |
| 618 | "Kiểm tra công thức" thành một trạng thái riêng trong luồng | Máy chủ đã chặn khi còn ô tính lỗi; biến nó thành **một trạng thái** là đổi luồng, chủ yếu ở giao diện | 🖥️ **xếp nhầm cột** |

**Tạm kết `payroll`:** 3 đúng · 2 sai · 1 đúng một phần · 3 xếp nhầm cột.

---

## `onboarding` — 8 dòng (6 Vừa, 2 Thấp)

| Dòng | Mục | Đo được | Kết luận |
|---:|---|---|---|
| 522 | Đồng bộ đầu mục **theo sự kiện** thay vì đối soát khi mở trang | Rust vẫn **chưa có** event bus nội bộ (chú thích đầu `onboarding.rs:11`), nhưng **có** `reconcile_stale` chạy theo lịch (`:766`, `:786`) nên % tiến độ ở danh sách quy trình không còn đứng yên | ⚠️ **đúng một phần** |
| 523 | **Nhập Excel hàng loạt** hồ sơ hội nhập | **CÓ**: `GET/POST /api/onboarding/import` (`onboarding.rs:671` → `import_template` / `import_run`) | ✅ **bảng sai** |
| 524 | **Bàn giao khi nghỉ việc**: quét việc/đề xuất còn mở, buộc chuyển trước khi khóa tài khoản | **CÓ ĐỦ, ở tầng quản trị**: `GET /handover/hooks`, **`POST /handover/preview`** (quét), **`POST /handover`** (chuyển + khóa tài khoản), `GET /handover/logs`, bảng `handover_logs` (`server/core/schema.js:235`); 18 phân hệ có móc nối (`admin/platform.rs:101`). Chỉ **chưa gọi được từ màn hình Hội nhập** | ✅ **bảng sai** — và ghi chú *"đây là rủi ro thật khi người nghỉ việc"* **sai**: cơ chế có sẵn |
| 525 | Trừ **ngày lễ** khi tính hạn đầu mục | **CÓ**: `due_date` (`onboarding.rs:310-328`) tra `cal` (bảng `holidays`, kể cả `makeup` làm bù) TRƯỚC rồi mới lùi về luật cuối tuần | ✅ **bảng sai** |
| 526 | Liên thông **Tuyển dụng → Hội nhập** tự khởi tạo quy trình | **CÓ**: `recruit/campaign.rs:1843` gọi `onboarding::start_for_hire(...)` ngay khi tuyển, rồi ghi `rc_candidates.onboarding_id` (`:1845`) và trả về trong phản hồi (`:1847`) | ✅ **bảng sai** |
| 613 | Nối **Đào tạo**: khóa học / bài kiểm tra tính vào hoàn tất hội nhập | **CÓ**: `ob_items.course_id`, và đầu mục **tự đóng** khi học viên hoàn thành khóa (`onboarding.rs:529-530`) | ✅ **bảng sai** |
| 614 | Gắn móc **tìm kiếm chung, tóm tắt trang chủ, Cổng nhân viên** | **CÓ**: `onboarding/overview.rs` có `search()` (`:15`) và **4 thẻ** trang chủ | ✅ **bảng sai** |
| 447 | Biểu mẫu khai báo của người mới → đề xuất cập nhật hồ sơ | Dòng tự ghi là đã làm máy chủ | ✅ (đã ghi sẵn) |

**Tạm kết `onboarding`:** 0 đúng · 6 sai · 1 đúng một phần. **Đây là phân hệ sai nặng nhất tới giờ.**

---

## `booking` — 8 dòng (6 Vừa, 2 Thấp)

| Dòng | Mục | Đo được | Kết luận |
|---:|---|---|---|
| 485 | **Nhóm tài nguyên** + phân quyền theo nhóm (vd "Xe công") | **CÓ**: bảng `bk_groups` (có `manager_id`) và `bk_resource_groups` — đúng ví dụ *"Xe công"* mà dòng này nêu (`booking/extra/tests.rs:36-37`) | ✅ **bảng sai** |
| 486 | Trường tùy chỉnh theo mục đích sử dụng | Không tìm thấy trường động nào trong `booking` | ❌ **bảng đúng** |
| 487 | **Thời hạn (SLA) cho người duyệt** + nhắc trước hạn | **CÓ**: `GET/PUT /api/booking/sla` (`booking/extra.rs:14`), `sla_hours` (`:125`), và `sla_tick` chạy theo lịch (`booking.rs:2367`) | ✅ **bảng sai** |
| 488 | Xuất Excel **đúng danh sách đang lọc** ở tab Danh sách | Không có tuyến xuất cho danh sách đơn (báo cáo tháng thì có) | ❌ **bảng đúng** |
| 489 | Lưới thời gian **ngang theo giờ** trong ngày | Dữ liệu `start_at`/`end_at` đã đủ; cách vẽ là việc giao diện | 🖥️ **xếp nhầm cột** |
| 490 | 409 Conflict thành màn lỗi riêng có gợi ý đổi giờ | Máy chủ đã trả đúng 409 kèm thông điệp; màn lỗi là việc giao diện | 🖥️ **xếp nhầm cột** |
| 580 | **Người theo dõi tài nguyên** (nhận thông báo mọi lượt đặt) | **CÓ**: `svc.notify_watchers(kind, resource_id, …)` chạy ở cả ba chỗ tạo / duyệt / hủy (`booking.rs:1119, 1311, 1335`), loại thông báo `booking.watch` | ✅ **bảng sai** |
| 581 | **Tạo công việc từ lượt đặt** | **CÓ**: `booking/extra.rs:442-451` dựng `tasks::NewTask` rồi gọi `TaskService::create` | ✅ **bảng sai** — ghi chú *"Chưa có cả ở máy chủ"* **sai hẳn** |

**Tạm kết `booking`:** 2 đúng · 4 sai · 2 xếp nhầm cột.

---

## `goals` — 8 dòng (3 Vừa, 5 Thấp)

| Dòng | Mục | Đo được | Kết luận |
|---:|---|---|---|
| 502 | Sơ đồ căn chỉnh dạng bản đồ | `parent_id` đã đủ dữ liệu; cách vẽ là việc giao diện (dòng tự ghi "không bắt buộc") | 🖥️ **xếp nhầm cột** |
| 503 | KR lấy số từ **cột tổng hợp của Bảng dữ liệu** | Không có chỗ nào trong `goals` đọc sang `tables` | ❌ **bảng đúng** |
| 504 | **Sao chép khung mục tiêu từ kỳ trước** | **CÓ**: `POST /api/goals/periods/{pid}/copy` (`goals.rs:1506` → `goals/copy.rs:35`) | ✅ **bảng sai** — ghi chú *"Máy chủ chưa có"* **sai** |
| 593 | Liên kết chéo giữa các mục tiêu | Không có bảng liên kết nào ngoài `parent_id` | ❌ **bảng đúng** |
| 594 | Bộ chỉ số (metric), nhóm chỉ số, công thức | Không có `metric` ở đâu trong `goals` | ❌ **bảng đúng** |
| 595 | Check-in tự động từ nguồn ngoài qua webhook | Không có `webhook` trong `goals` (đi vòng qua phân hệ Tự động hóa thì được) | ❌ **bảng đúng** |
| 596 | Mức tự tin **riêng từng KR** | `gl_checkins.confidence` ghi ở **cấp mục tiêu** mỗi lần check-in, không theo từng KR | ❌ **bảng đúng** |
| 597 | Bình luận / ghi nhận **ngay dưới từng lần check-in** | Mỗi check-in **đã có** trường `note` của người check-in (`goals.rs:1109`), nhưng **không có luồng bình luận** gắn vào từng lần check-in | ⚠️ **đúng một phần** |

**Tạm kết `goals`:** 5 đúng · 1 sai · 1 đúng một phần · 1 xếp nhầm cột. **Phân hệ chính xác nhất tới giờ.**

---

## `drive` — 6 dòng đo (3 Vừa, 3 Thấp; dòng 442 đã ghi sẵn là xong)

| Dòng | Mục | Đo được | Kết luận |
|---:|---|---|---|
| 498 | Khối **Hồ sơ ký điện tử liên quan** trong ngăn chi tiết tệp | `esign` có `file_id` ở nhiều bảng nhưng **không có tuyến tra hồ sơ ký theo `file_id`** | ❌ **bảng đúng** |
| 499 | Đặt khung chữ ký / mã QR **trực tiếp trên trang PDF** | Thuộc `esign`; chưa thấy phần đặt khung trên trang | ❌ **bảng đúng** |
| 500 | **Kéo thả** mục vào thư mục trên cây | Máy chủ đã có tuyến Di chuyển; kéo thả là việc giao diện | 🖥️ **xếp nhầm cột** |
| 586 | **Tải lên cả thư mục** + tải nhiều tệp về dạng **nén** | **Nửa đã có**: `GET /api/drive/zip` (`drive.rs:2064` → `export.rs:108 zip_items`) tải tới 200 mục, cả tệp lẫn thư mục. **Tải lên** cả thư mục thì chưa (không có xử lý đường dẫn tương đối) | ⚠️ **đúng một phần** |
| 587 | Xem trước Word / Excel trong ứng dụng | Không có; dòng tự ghi là đủ dùng khi tải về | ❌ **bảng đúng** |
| 588 | **Xuất danh sách tài liệu ra Excel** (kiểm kê theo không gian) | **CÓ**: `GET /api/drive/export` (`drive.rs:2063` → `export.rs:52 export_list`), lọc theo `space` / `folder` / `dept` | ✅ **bảng sai** — ghi chú *"hiện chỉ có hộp Thống kê dung lượng"* **sai** |

**Tạm kết `drive`:** 3 đúng · 1 sai · 1 đúng một phần · 1 xếp nhầm cột.

---

## `docs` — 7 dòng (3 Vừa, 4 Thấp)

| Dòng | Mục | Đo được | Kết luận |
|---:|---|---|---|
| 495 | Xuất danh sách / sổ ra **Excel (.xlsx) thật** | **CÓ**: lớp `as_xlsx` gắn vào router (`docs.rs:746`), `format=xlsx` được chấp nhận (`docs/csv.rs:11`) — cùng dữ liệu CSV, chuyển sang bảng tính | ✅ **bảng sai** — ghi chú trích đúng một **chú thích đã lỗi thời** trong `docs/csv.rs` |
| 496 | Kho tri thức dạng cây (không gian, trang con, mục lục tự động) | `/api/wiki/*` thật sự chưa có | ❌ **bảng đúng** |
| 497 | Xác nhận đã đọc cho trang quy chế trong kho tri thức | Phụ thuộc 496 | ❌ **bảng đúng** |
| 582 | **Mã QR** trên bản in văn bản | `docs/print.rs` sinh .docx theo mẫu, không có phần QR | ❌ **bảng đúng** |
| 583 | Soạn thảo theo khối, nhúng thẻ, nhắc @ | Chưa có; dòng tự ghi là ngoài nghiệp vụ văn thư NĐ 30 | ❌ **bảng đúng** |
| 584 | Bình luận gắn **từng đoạn** + trạng thái đã giải quyết | Bình luận hiện ở cấp văn bản | ❌ **bảng đúng** |
| 585 | Ký số bằng **chứng thư CA thật** | Chỉ có ký điện tử nội bộ | ❌ **bảng đúng** |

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
| 607 | Lịch hợp nhất ngày / tuần / tháng | Dòng tự ghi là giao diện ghép được từ `/week` + `/rooms/schedule` | 🖥️ **xếp nhầm cột** |

**Tạm kết `meetings`:** 0 đúng · 6 sai · 1 xếp nhầm cột.
