# API thiếu hoặc trả lỗi — phát hiện khi dựng giao diện

> Antigravity ghi vào đây thay vì bịa dữ liệu; phiên Claude Nền xử lý phía máy chủ.

> ## ✅ ĐÃ ĐO LẠI BẰNG MÁY — 02/01/2027
>
> Tệp này ghi dần trong lúc dựng giao diện nên **phần lớn đã lỗi thời**. Đã rút tất cả 45 tuyến API
> mà tệp nêu tên rồi dò từng tuyến trong bảng định tuyến thật của bản Rust:
>
> - **42/45 tuyến ĐÃ CÓ** ở bản Rust. Các mục bên dưới về `format=xlsx`, tệp đính kèm, `can_delete`,
>   xuất dữ liệu của `citizen`… đều đã xong trong các đợt sau, chỉ chưa xóa khỏi tệp này.
> - `POST /api/meetings/{id}/guests/send` — **cố ý để Node** (gửi thư mời khách ngoài cơ quan), xem
>   ghi chú ngay trong mã `meetings/ext.rs:993`. Không phải khoảng cách.
> - `GET /api/portal/summary` — mục 122 chỉ là **đề nghị**, bản Node cũng chưa từng có tuyến này.
> - `GET /api/chat/presence` — **khoảng cách thật, đã vá 02/01/2027**: trước đây bản Rust trả
>   `online: false` cứng cho mọi người. Nay hỏi sang Node qua `GET /_internal/online` (chỉ Node giữ
>   kết nối SSE nên chỉ Node biết ai đang mở trang); hỏi không được thì coi như ngoại tuyến.
>
> ⛔ **Đừng dùng tệp này để giao việc** — cùng lỗi với cột "Cần máy chủ" của danh mục khoảng cách:
> nó ghi lại *điều người dựng giao diện gặp lúc đó*, không phải *điều còn thiếu bây giờ*.

| Phân hệ | METHOD đường dẫn | Đã gửi gì (tóm tắt) | Kết quả (mã lỗi, lời báo) | Cần cho chức năng nào |
|---|---|---|---|---|

## Tệp đính kèm & bình luận dùng chung (`GET /api/files`, `GET /api/comments`)

Hai tuyến chung này do **Node phục vụ** (`server/core/routes.js` → `files.listFor`, `comments.list`);
bản Rust chưa port, đi qua proxy. Danh sách trả về **KHÔNG có cờ `can_delete`** cho từng tệp / bình luận:

| METHOD đường dẫn | Trả gì (tóm tắt) | Thiếu | Cần cho chức năng nào |
|---|---|---|---|
| `GET /api/files?entity=&entity_id=` | `id, original_name, mime, size, created_at, uploaded_by, uploaded_by_name` | **`can_delete`** (và cờ khóa trình ký) theo từng tệp | `AttachmentsPanel.vue` hiện/ẩn nút xóa đúng người |
| `GET /api/comments?entity=&entity_id=` | `c.* , user_name, avatar_color, files[]` | **`can_delete`** theo từng bình luận. *Đã có ở bản Rust, nhóm `comments` (kèm `can_edit`); bản Node chưa có, nên khi cờ tắt vẫn thiếu; `CommentsPanel.vue` chưa đọc cờ* | `CommentsPanel.vue` hiện/ẩn nút xóa đúng người |

Luật xóa THẬT nằm ở máy chủ (`server/core/files.js` `softDelete`, `server/core/services.js` `comments.remove`) và
phụ thuộc per-object: thực thể khai `canDeleteFile` thì **chính nó** quyết (quản trị `*` không vượt — vd `citizen`/`chat`
khai `() => false`), tệp đang trình ký bị `isFileLocked` khóa **kể cả admin**; bình luận chỉ người viết hoặc `*`
(mà còn phải xem được thực thể) mới xóa. Giao diện **không thể** suy đúng luật này ở trình duyệt.

Hệ quả hiện tại: `AttachmentsPanel.vue`/`CommentsPanel.vue` tự so người đăng với người đăng nhập → nút xóa
**hiện cho người không đủ quyền** (bấm vào 403, trông như hỏng) và **bị giấu với người có quyền** (vd tổ trưởng
duyệt, người quản lý tài sản). Đã sửa giao diện để **ưu tiên cờ `can_delete` nếu máy chủ trả về** (boolean), chỉ
suy ở client khi chưa có cờ (giữ nguyên, KHÔNG nới rộng). Cần máy chủ bổ sung `can_delete` (và nên có cờ khóa
trình ký) cho hai tuyến trên để giao diện dựng nút đúng quyền thật.

**Cập nhật đợt 3 (w4):** bật `PORTED_CORE=files` thì `GET /api/files` do Rust trả lời, có thêm `can_delete` và
`locked_for_signing` cho từng tệp. Cờ tắt (mặc định) thì như mô tả trên. `GET /api/comments` không thuộc gói này.

**Lỗi nhỏ ở Node (Rust giữ y hệt, chưa sửa):** `POST /api/files` gửi sai tên trường tệp (khác `files`) hoặc quá
20 tệp trả **500** "Đã xảy ra lỗi hệ thống" thay vì 400 kèm lý do.

## delegation (Ủy quyền)

| METHOD đường dẫn | Hiện trạng | Cần cho chức năng nào |
|---|---|---|
| GET /api/delegation?format=csv\|xlsx | Rust chưa tự xuất, chuyển tiếp sang Node | Nút Excel/CSV (tắt Node thì lỗi) |
| GET /api/delegation?format=xlsx | **Không có thật**: `server/modules/delegation/index.js:210` chỉ xử lý `format === 'csv'`, giá trị khác rơi xuống `res.json(rows)` nên tệp tải về là JSON đội tên .xlsx. Giao diện (2026-12-25) đã bỏ nút "Excel", chỉ còn nút CSV. | Xuất danh sách ủy quyền ra Excel thật (cần máy chủ sinh xlsx) |
| (nền) `delegation.start_notice` và thẻ tổng quan | Vẫn chỉ chạy ở Node | Nhắc người nhận khi ủy quyền đặt trước bắt đầu hiệu lực |

## gpmb
- `POST /api/gpmb/import/preview` và `/commit`: không đặt `DefaultBodyLimit` → mặc định axum 2 MB (đọc mã, chưa gọi thử); bản Node nhận 5 MB. Giao diện tạm giới hạn tệp .xlsx 1,4 MB.

## citizen
| METHOD đường dẫn | Tình trạng | Ảnh hưởng ở giao diện |
|---|---|---|
| GET /api/citizen/{petitions,receptions,reports}/export · PUT /api/citizen/config · DELETE /api/citizen/files/{fid} · POST /api/citizen/petitions/{id}/workflow | Rust chuyển tiếp sang Node | Xuất sổ/báo cáo, lưu cấu hình, xóa tệp, tạo phiếu quy trình (tắt Node thì lỗi) |
| GET /api/files/{id} (tệp đơn/lượt tiếp) | Lõi Rust chưa có luật `canViewFile` (TODO trong citizen/mod.rs), đang dựa vào Node | Khi port /api/files phải giữ: tệp bản ghi bí mật chỉ người được xem danh tính mới tải |
| PUT /api/citizen/receptions/{rid} | Không khôi phục số CCCD che của người đại diện (đơn thư thì có) | Giao diện khóa sửa danh sách người đại diện khi số đang che |

## ipm (Dự án đầu tư) — lane FE2

| Phân hệ | METHOD đường dẫn | Đã gửi gì (tóm tắt) | Kết quả (mã lỗi, lời báo) | Cần cho chức năng nào |
|---|---|---|---|---|
| ipm | GET /api/ipm/projects/{id} | — (đọc mã) | `perms` không có cờ xem/bình luận/đính kèm per-object; quản trị chỉ có `*` thấy tab "Trao đổi & tệp" nhưng bị từ chối | Ẩn tab tệp, trao đổi đúng quyền |
| ipm | PUT /api/ipm/disbursements/{id} | đổi `pay_date`, không gửi `plan_year` (đọc mã) | Giữ `plan_year` cũ thay vì theo năm ngày mới — cần xác nhận có đúng ý | Sửa lần giải ngân |
| ipm | GET /api/ipm/reports/disbursement | `unit=1000000` (đọc mã) | JSON vẫn trả đồng, `unit` chỉ áp dụng cho xlsx | Xem báo cáo theo triệu đồng |

## assets (lane FE2)

- `GET /api/assets/{id}`: chưa có cờ theo từng nghiệp vụ biên bản (cấp phát/điều chuyển/thu hồi/sửa chữa/thanh lý); FE hiện theo `perm.manage` + tình trạng, backend vẫn kiểm lại.
- Còn chuyển tiếp Node (cần Node chạy): `POST /api/assets/import`, `PUT /api/assets/settings`, mọi `?format=csv|xlsx`, QR `?format=png`.
- Chưa có tuyến tìm tài sản gọn cho ô chọn: form biên bản đang tìm bằng `GET /api/assets?q=&size=30`, nhập/quét mã bằng `GET /api/assets/lookup` từng mã một (chưa có tra nhiều mã một lần).
- Trường tùy biến cho tài sản (dòng 81 `assets.md`): máy chủ chưa có bảng `ast_custom_fields`, `meta` không trả `customFields`; giao diện không tự chế.
| automation | `POST /api/automation/rules/{id}/test` (execute), `POST /api/automation/runs/{runId}/retry` | hành động `workflow`, webhook `https://` | 400, bản Rust chưa chạy được | Chạy thật, chạy lại |
| drive | `GET /api/drive/search` | từ khóa | không trả `favorite` | Bỏ yêu thích từ kết quả tìm |
| drive | `GET /api/drive/folders/{id}` | — | không trả `favorite`, `updated_by_name` | Chi tiết thư mục |
| drive, chat | `POST /api/files`, `GET /api/files/{id}`, `GET /api/chat/presence` | — | chưa port, phụ thuộc Node qua proxy | Tải tệp, trạng thái trực tuyến |
| chat | `GET /api/chat/assistant` | — | không trả `roles` | Cấu hình trợ lý |
| chat | `GET /api/chat/conversations/{id}` | — | không có cờ quyền webhook | Ẩn/hiện webhook |
| chat | `GET /api/auth/me` | — | không trả phòng đang quản lý, phân hệ được dùng | Kênh theo phòng, nút lập đề xuất |
| meetings | `POST /api/meetings/{id}/guests/send` | — | chỉ có ở Node | Gửi giấy mời |
| meetings | `GET /api/meetings/meta`, `GET /api/meetings/{id}` | — | `mail_configured` luôn `false`; `templates` luôn `[]` | Gửi thư, chọn mẫu |
| meetings | `GET /api/meetings/{id}` | — | `agenda` (chuỗi) bị mảng mục chương trình ghi đè | Nội dung dự kiến |
| workflow | `GET /api/workflow/jobs`, `GET /api/workflow/jobs/{id}` | — | thiếu cờ thao tác hàng loạt, mở khóa tệp | Ẩn/hiện nút |
| workflow | `POST /api/workflow/templates/{id}/print-templates` | — | còn proxy sang Node | Thêm mẫu in |
| onboarding | GET/POST /api/onboarding/items/{iid}/form | - | Rust luôn trả 400 (chờ hrm) | Biểu mẫu cá nhân; chưa nên bật PORTED_MODULES |
| onboarding | PUT /api/onboarding/template-items/{iid}, PUT /items/{iid} | chuỗi rỗng | Giữ giá trị cũ | Xóa mô tả, liên kết, ghi chú |
| onboarding | GET /api/onboarding/meta | - | profile_fields rỗng | Nhãn trường hồ sơ |
| goals | GET /api/goals | - | can_edit không tính cây khóa; can_checkin không tính mục tiêu hủy; thiếu cờ tạo/nhập theo kỳ | Ẩn/hiện nút |
| training | POST /api/training/attempts/{aid}/grade | - | Không ghi graded_by | Tên người chấm |
| training | POST /api/training/attempts/{aid}/submit | thiếu answers | Ghi đè đáp án đã lưu thành rỗng | Nộp bài |
| esign | POST /api/esign/{id}/number | - | Đã nhận vai trò number khi tạo (26/12/2026), nhưng thao tác điền số còn chuyển tiếp sang Node | Điền số khi đã tắt Node |
| esign | POST /api/esign/verify, verify_url | - | Thông báo cũ "chưa đóng dấu"; verify_url trỏ giao diện cũ /#/ | Xác minh |
| admin | POST /api/admin/users | users.manage, không roles.manage | 403 (Node chỉ kiểm khi gửi roles) | hr tạo tài khoản |
| kpi | GET /api/kpi/violations, /annual/{id}, /quarter | - | Thiếu cờ xuất Phụ lục II, actions.recompute, cờ kiến nghị/trả lời theo dòng | Ẩn/hiện nút |

## Thanh bên (SideNav) — ĐÃ ĐÓNG (chấm lại 26/12/2026 08:29)

`GET /api/auth/me` trên Rust đã trả `nav`; `web/src/components/layout/nav.js` lọc thanh bên theo danh sách đó. Huy hiệu khách và hạn tài khoản hiện ở `AppShell.vue`.

## Khung ứng dụng / xác thực (nhánh fe/quantri)

| METHOD đường dẫn | Hiện trạng | Ảnh hưởng / đề nghị cho máy chủ |
|---|---|---|
| `GET /api/auth/me`, `POST /api/auth/login` (Rust) | Không trả `must_setup_2fa`, `twofa_required` | Giao diện phải gọi thêm `GET /api/me/security` sau đăng nhập. Nên trả cờ ngay trong `me` |
| `POST /api/auth/login` (Rust) | `LoginReq` không nhận `remember`; bước 2FA cũng ghi `remember = 0` | Chưa làm ô "Ghi nhớ đăng nhập" (làm ô giả thì vô tác dụng) |
| Liên kết đặt lại mật khẩu trong email (Node) | Dạng `${app_url}/#/reset-password?token=…` | Chỉ mở giao diện mới khi `app_url` kết thúc bằng `/ui`; để trống `/ui` thì mở bản cũ |
| `public/sw.js` | Mọi điều hướng đều lưu đệm vào khóa `/` | Chưa đăng ký service worker từ `/ui` (sẽ ghi HTML của `/ui` đè trang bản cũ khi mất mạng). Cần sửa `sw.js` trước |

## Khoảng cách mức Cao từ tổng hợp §4 (chưa có API máy chủ — xem `BASE-LARK-CON-THIEU.md`)

Các mục sau cần máy chủ mở rộng/bổ sung tuyến (giao diện không tự bịa dữ liệu). Đã bỏ hai mục `drive` gửi trình ký và `onboarding` biểu mẫu khai báo: nhánh `fix/may-chu-dot2` đã làm.

| Phân hệ | Chức năng mức Cao | Tình trạng máy chủ hiện tại |
|---|---|---|
| `assets` | Nhập tài sản từ Excel (.xlsx) | `/api/assets/import` và `?format=xlsx` còn phụ thuộc Node; Rust chưa có crate đọc/ghi xlsx |
| `automation` | Kích hoạt theo lịch và nhắc trước hạn N ngày | Mới chỉ kích hoạt theo sự kiện |
| `dashboard` | Widget tiến độ dự án / giải ngân vốn | Chưa có khóa widget và truy vấn khối mới trong `dashboard.rs` |
| `delegation` | Nhật ký việc đã xử lý thay mặt trong thời gian ủy quyền | Chưa có tuyến tổng hợp theo ủy quyền |
| `drive` | Cờ khóa trình ký trên danh sách Drive | Lõi đã chặn xóa/ghi đè nhưng danh sách chưa trả cờ để hiển thị huy hiệu |
| `gpmb` | Cảnh báo hạn niêm yết dự thảo và hạn thông báo thu hồi đất | `listing_days`, `notice_days_*` đã lưu nhưng chưa có logic tính cờ cảnh báo |
| `hrm` | Bàn giao nhân sự khi thôi việc / điều động | Không có tuyến Rust nào cho bàn giao nhân sự |
| `ipm` | Lịch nhắc tự động hằng ngày trên Rust | Lịch 07:40 vẫn chạy ở Node; Rust mới có chạy tay `POST /api/ipm/reminders/run` |
| `kpi` | Mở danh sách bằng chứng chi tiết từ dòng tiêu chí | Mới trả số tổng hợp trong `suggestions`, chưa có tuyến trả danh sách chi tiết |
| `meetings` | Tìm giờ trống (lưới rảnh/bận không lộ tiêu đề họp) | Chưa có tuyến `GET /api/meetings/availability` |
| `onboarding` | Lịch chạy nhắc hết thử việc hằng ngày (07:30) | Có tuyến `/probation/run` nhưng chưa có bộ lập lịch |
| `portal` | Kho ứng dụng theo vai trò | Chưa có tuyến trả danh mục phân hệ được cấp quyền |
| `portal` | Ghim lối tắt phân hệ cá nhân | Chưa có bảng `rs_portal_user_prefs` và tuyến `PUT /api/portal/prefs` |
| `portal` | Trung tâm "Cần bạn xử lý" tách khỏi số liệu tham khảo | Đề nghị `GET /api/portal/summary` phân biệt `kind: action` / `info` |
| `chat` | Thẻ duyệt đề xuất ngay trong tin nhắn | Gói 2 (28/12/2026): thuộc phân hệ `chat`, chưa làm |
| `requests` · `workflow` | Trình bước ký tự tạo hồ sơ ký và hiện tiến độ ký trên dòng thời gian | Mới có bước bắt buộc ký (28/12/2026) |
| `tables` | Cột Tra cứu (Lookup) thành cột thật | Mới hiển thị trong chú giải ô Liên kết |
| `tables` | Cột Tổng hợp (Rollup) | Chưa có ở máy chủ lẫn giao diện |
| `tables` | Thanh tổng hợp cuối bảng (Đếm/Tổng/TB) | Chưa có tuyến trả số tổng hợp |
| `training` | Kết xuất PDF chứng nhận từ máy chủ | Rust chưa sinh PDF chứng nhận |
| `onboarding` | Gỡ người phụ trách mặc định khi khởi tạo quy trình (dòng 25) | `POST /api/onboarding/processes` bỏ qua `owners` bằng 0 hoặc rỗng |

## Phát hiện khi chạy bộ hợp đồng qua cổng Rust (gói 8, 25/12/2026)

Nhánh gói 8 không sửa các phần này; chưa đối chiếu với bản dựng của `main`.

| Phân hệ | Đường dẫn | Hiện tượng |
|---|---|---|
| meetings, delegation, booking, tasks | `...?format=csv&as=xlsx` | Cổng Rust không trả tệp xlsx |
| core | Mã API `Authorization: Bearer` trên tuyến Rust đã nhận | Trả 401 "Phiên đăng nhập đã hết hạn" |
| drive | Tìm trong nội dung tệp Word, PDF | 2 ca không đạt |
| hrm | Bộ `tests/contract/hrm` | Dừng ở ca đầu (`r.data.every is not a function`) |
| admin | SSO với hệ thống định danh | Chưa có ở cả hai bản |


## booking — người quản lý nhóm tài nguyên (gói 6, 28/12/2026)

| METHOD đường dẫn | Hiện trạng | Cần cho chức năng nào |
|---|---|---|
| `GET /api/files`, `GET /api/comments` với `entity=booking` | Node phục vụ và chưa biết bảng nhóm tài nguyên (bảng riêng của Rust) nên người chỉ liên quan qua vai trò **quản lý nhóm** bị 403. Người này vẫn xem và duyệt lượt đặt được; `/ui` ẩn hai khối tệp và trao đổi (`can.files = false`). | Đính kèm, trao đổi cho người quản lý nhóm — cần port hai tuyến chung sang Rust |
| Thư và nhắc việc của bản Node (tiến trình nền) | Không gửi cho người quản lý nhóm; thông báo do tuyến Rust tạo thì có | Nhắc lượt đặt chờ duyệt |
## Ghi nhận của đợt 2, phiên w7 (28/12/2026)

| Phân hệ | Chỗ còn thiếu | Ghi chú |
|---|---|---|
| `ipm` | Ô tổng hợp trang chủ, bàn giao dự án khi cán bộ nghỉ việc | Vẫn do lõi Node phục vụ; cổng Rust chưa có tuyến |
| `automation` / lõi | Luồng sự kiện (SSE) cho chỉ báo kết nối | Do Node phát, cổng chỉ chuyển tiếp; chờ quyết hướng bỏ Node |
| bộ `ipm-gpmb`, `assets` | Chạy `run.mjs --base <cổng Rust>` trên dữ liệu trống thì dừng sớm | Đạt đủ (228/0, 143/0) khi bỏ yêu cầu đổi mật khẩu lần đầu trên dữ liệu thử; chưa tìm nguyên nhân |
| bộ hợp đồng | Chạy nhiều bộ liền trên cùng một máy chủ có sẵn | Bộ trước làm khóa tài khoản của bộ sau; phải dùng máy chủ mới cho mỗi bộ |

## Bình luận — hành vi Node phát hiện khi port (Rust giữ nguyên, chờ HCTH quyết)

- `PUT /api/comments/{id}` không kiểm nội dung: sửa thành rỗng và dài quá 10.000 ký tự đều được, trong khi `POST` chặn cả hai.
- `POST /api/comments` với nội dung trống và `file_ids` không gắn được tệp nào vẫn tạo một bình luận rỗng.
## Ghi nhận của đợt 3, phiên w5 (28/12/2026) — hồ sơ cá nhân

| Phân hệ | Chỗ còn thiếu | Ghi chú |
|---|---|---|
| lõi (Node) | `PUT /api/me/profile` với `hide_phone`/`hide_email`/`hide_birth_date` = `null` hoặc `""` trả 500 (cột NOT NULL) | Rust trả 400, không ghi gì |
| lõi (Node) | `PUT /api/me/profile` nhận ngày sinh không có thật (vd 30/02) và `avatar_color` là chuỗi bất kỳ ≤ 20 ký tự | Rust giữ kiểm tra chặt hơn đã có; chờ HCTH quyết |
| lõi (Rust) | Tuyến do Rust phục vụ không nhận mã truy cập API (`Authorization: Bearer`), trả 401 | Lộ ra ở mục 4 của `tests/contract/core`; thuộc lane Nền |
| lõi (Rust) | `?format=csv&as=xlsx` của meetings, delegation, booking, tasks không đạt ca "xuất .xlsx thật" (vẫn trả 200) | Mục 1 của `tests/contract/core`; ngoài gói w5 |
## Ghi nhận của đợt 3, phiên w6 (28/12/2026)

| Tuyến | Ghi nhận | Ghi chú |
|---|---|---|
| `GET /api/search` | Phạm vi nhìn thấy của một vài nguồn cần HCTH rà lại (cả Node và Rust giữ theo luật hiện có) | Chi tiết báo trực tiếp, không ghi vào kho công khai; xem `song-song/dot3/KQ-w6.md` |
