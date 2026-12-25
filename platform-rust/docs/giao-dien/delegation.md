# Giao diện `delegation` — Ủy quyền : đối chiếu cũ ↔ `/ui` ↔ API

> Tệp cũ: public/js/modules/delegation.js (140 dòng) · Tệp mới: platform-rust/web/src/views/DelegationView.vue (301 dòng) + views/delegation/{DelegationFormModal, DelegationDetailDrawer}.vue + delegationState.js + api/delegation.js (≈596 dòng) · Ngày lập: 24/12/2026 · chấm lại 25/12/2026 trên giao diện đã làm lại

## 1. Tóm tắt
- Số chức năng (dòng bảng mục 2): 30 · `/ui` đã **Có: 15** · **Một phần: 12** · **Thiếu: 3** → mức phủ ≈ **70%** (Có = 1, Một phần = 0,5)
- **Khối "Hiện tại" ở đầu trang mới làm được một nửa**: đã có 3 ô đếm (đang ủy quyền / đang xử lý thay / sắp hiệu lực, bấm vào thì lọc danh sách) và một dải "Bạn đang xử lý thay: <tên>", nhưng **chưa có thẻ đúng nghĩa** — thiếu thời hạn, huy hiệu phạm vi, ghi chú (dòng 2, 4, 5) — và **thiếu hẳn các nút tắt** sang Đề xuất chờ duyệt / Đơn nghỉ chờ duyệt / Phiếu quy trình chờ xử lý (dòng 3), tức thứ người nhận ủy quyền cần nhất vẫn chưa có.
- **Hộp thoại tạo thiếu phần giải thích và các giá trị mặc định**: không có đoạn nói rõ người nhận xử lý thay theo phạm vi, người ủy quyền vẫn xử lý được, lịch sử ghi "thay mặt", ủy quyền không chuyển tiếp (dòng 23); mở ra chưa chọn sẵn phạm vi nào (dòng 21) và chưa đặt sẵn Từ = bây giờ, Đến = 17:30 ngày mai (dòng 20).
- **Bảng danh sách còn ba chi tiết nhỏ**: chưa có ảnh đại diện (dòng 12); phạm vi nối bằng dấu phẩy thay vì huy hiệu màu kèm ghi chú (dòng 14); dòng "Tạo hộ bởi…" cùng người hủy / thời điểm hủy chỉ xem được khi mở ngăn chi tiết (dòng 15, 16). Nút Hủy cũng vẫn phải mở ngăn chi tiết, không có trên dòng.
- **Chưa đưa bộ lọc lên địa chỉ** (`status`, `q`, `scope_code`) và chưa hỗ trợ `?new=1` để mở sẵn hộp thoại tạo (dòng 27); thiếu dòng nhắc quy tắc ở chân trang (dòng 28) và thông điệp rỗng riêng theo từng tab (dòng 29).
- **LỖI cần sửa:** nút **Excel** gọi `?format=xlsx` nhưng Node chỉ xử lý `format === 'csv'`, nên tệp `.xlsx` tải về thực chất chứa JSON (dòng 26).
- **Đã hết các lỗi chặn của bản 24/12:** 4 tab phạm vi (`related / mine / received / all`) đã có và ghi lên địa chỉ; danh sách cán bộ lấy từ `GET /api/directory/users` nên người thường tạo được ủy quyền; giờ phút hiện đủ ở bảng và chi tiết; `q`, `status` (có cả `open`), `scope_code`, `user_id` đều gửi lên máy chủ; tạo hộ, xuất CSV, `warnings`, thông báo theo `state` và phép kiểm `can_cancel` đã đúng.

## 2. Bảng chức năng (theo giao diện cũ)

| # | Nhóm / màn hình | Chức năng (người dùng làm được gì) | API (METHOD đường-dẫn) | `/ui` | Ghi chú cho người dựng |
|---|---|---|---|---|---|
| 1 | Đầu trang | Tiêu đề "Ủy quyền", dòng mô tả, nút **Tạo ủy quyền** | — | **Có** | `/ui` có thêm nút "Tải lại". |
| 2 | Khối đang hiệu lực (đầu trang) | Thẻ "Bạn đang **xử lý thay** <người ủy quyền> đến <giờ ngày>" + huy hiệu phạm vi + ghi chú | GET /api/delegation/current | **Một phần** — dải "Bạn đang xử lý thay: <tên>" dựng từ `/current`; thiếu thời hạn, huy hiệu phạm vi, ghi chú và viền màu nhấn | Trả `{ given: [...], received: [...] }`. Lọc `state === 'active'` trong `received`. Viền trái màu nhấn. |
| 3 | Khối đang hiệu lực | Nút tắt tới nơi xử lý thay theo từng phạm vi: `requests` → "Đề xuất chờ duyệt" (`/requests?scope=todo`), `timeoff` → "Đơn nghỉ chờ duyệt" (`/timeoff?scope=approve`), `workflow` → "Phiếu quy trình chờ xử lý" (`/workflow?scope=mine`) | — (điều hướng) | **Có** (nút tắt trong dải đang xử lý thay của `DelegationView.vue`) | Chỉ hiện nút cho phạm vi có trong `d.scopes`. |
| 4 | Khối đang hiệu lực | Thẻ "Bạn đang **ủy quyền cho** <người nhận> đến …" + nút **Hủy trước hạn** ngay trên thẻ | GET /api/delegation/current · POST /api/delegation/{id}/cancel | **Một phần** — ô thống kê "Tôi đang ủy quyền" bấm để lọc danh sách; chưa có thẻ nêu tên người nhận và hạn, hủy vẫn phải mở ngăn chi tiết | Lọc `state === 'active'` trong `given`; nút chỉ hiện khi `can_cancel`. |
| 5 | Khối đang hiệu lực | Dòng "Sắp có hiệu lực: A ủy quyền cho B, từ … đến …" | GET /api/delegation/current | **Một phần** — có ô đếm riêng "Sắp hiệu lực" (không gộp vào đang hiệu lực), bấm để lọc `status=upcoming`; chưa có dòng nêu tên và khoảng thời gian | `/current` trả cả bản ghi chưa đến giờ (`state: 'upcoming'`). Đừng đếm chúng là "đang hiệu lực". |
| 6 | Tab phạm vi | Tab **Tôi ủy quyền** (mặc định) | GET /api/delegation?scope=mine | **Có** — `scope=mine`, ghi lên địa chỉ | `/ui` chỉ có "Tất cả" và "Đang hiệu lực". |
| 7 | Tab phạm vi | Tab **Tôi được ủy quyền** | GET /api/delegation?scope=received | **Có** — `scope=received` | Trạng thái rỗng riêng: "Chưa có ai ủy quyền cho bạn". |
| 8 | Tab phạm vi | Tab **Toàn cơ quan** — chỉ hiện khi có quyền quản lý | GET /api/delegation?scope=all | **Có** — chỉ hiện khi `meta.canManage`; tab này có thêm ô lọc theo người (`user_id`) | Ẩn/hiện theo `meta.canManage` (GET /api/delegation/meta). Không có quyền mà gọi → 403 "Bạn không có quyền xem toàn bộ ủy quyền". |
| 9 | Bộ lọc | Tìm theo tên người ủy quyền, người nhận, ghi chú | GET /api/delegation?q= | **Có** — gửi `q` lên máy chủ, trễ gõ 300ms | Máy chủ tìm trong `principal_name`, `delegate_name`, `note`. Tối đa 2000 dòng một lần. |
| 10 | Bộ lọc | Lọc trạng thái: Mọi trạng thái / **Đang và sắp hiệu lực** (`open`) / Chưa đến hiệu lực (`upcoming`) / Đang hiệu lực (`active`) / Đã hết hạn (`expired`) / Đã hủy (`cancelled`) | GET /api/delegation?status= | **Có** — đủ cả "Đang và sắp hiệu lực" (`open`); nhãn lấy từ `meta.statuses` | Nhãn trạng thái lấy từ `meta.statuses`. |
| 11 | Bộ lọc | Hiện số bản ghi "N ủy quyền" | — | **Một phần** — 3 ô thống kê lấy từ `/current` (số thật, bấm để lọc); không hiện số bản ghi của danh sách đang lọc | `/ui` thể hiện bằng 4 ô thống kê. Lưu ý "Tôi ủy quyền / Tôi được nhận" đang đếm trên danh sách đã tải, không phải số thật theo phạm vi. |
| 12 | Bảng danh sách | Cột **Người ủy quyền** và cột **Người nhận ủy quyền**: ảnh đại diện + họ tên + tên phòng | GET /api/delegation | **Một phần** — đã tách hai cột kèm tên phòng; chưa có ảnh đại diện | Trường: `principal_id`, `principal_name`, `principal_department_name`, `delegate_id`, `delegate_name`, `delegate_department_name`. |
| 13 | Bảng danh sách | Cột **Thời gian** có giờ phút: "08:00 14/12/2026 — đến 17:30 18/12/2026" | GET /api/delegation | **Có** — `fmtDateTime` hiện đủ giờ phút, hai dòng "… / đến …" | `start_at`, `end_at` dạng `YYYY-MM-DD HH:MM:SS`. |
| 14 | Bảng danh sách | Cột **Phạm vi**: huy hiệu màu theo phạm vi (đề xuất tím, nghỉ phép cam, quy trình xanh) + dòng ghi chú bên dưới | GET /api/delegation · GET /api/delegation/meta | **Một phần** — tên phạm vi lấy từ `meta.scopes` nhưng nối bằng dấu phẩy, không huy hiệu màu; ghi chú vẫn chỉ thấy trong ngăn chi tiết | `scopes` là mảng mã (`requests`/`timeoff`/`workflow`); tên hiển thị lấy từ `meta.scopes` (đối tượng mã → tên). |
| 15 | Bảng danh sách | Dòng "Tạo hộ bởi <tên>" khi người tạo khác người ủy quyền | GET /api/delegation | **Một phần** — ngăn chi tiết luôn hiện "Người tạo"; bảng chưa có dòng "Tạo hộ bởi" khi người tạo khác người ủy quyền | So `created_by !== principal_id`, hiện `created_by_name`. |
| 16 | Bảng danh sách | Cột **Trạng thái** + với bản ghi đã hủy: người hủy, thời điểm hủy, lý do hủy | GET /api/delegation | **Một phần** — bảng dùng đúng `state`; người hủy, thời điểm hủy và lý do hủy chỉ xem được trong ngăn chi tiết | `state` (máy chủ tính: `upcoming`/`active`/`expired`/`cancelled`), `cancelled_by_name`, `cancelled_at`, `cancel_reason`. Dùng `state`, không dùng `status` (cột `status` chỉ có `active`/`cancelled`). |
| 17 | Hủy | Hủy ủy quyền, nhập lý do (không bắt buộc), xác nhận | POST /api/delegation/{id}/cancel `{ reason }` | **Có** — dùng đúng `can_cancel`, hộp xác nhận có ô lý do không bắt buộc (vẫn mở từ ngăn chi tiết, không có nút trên dòng) | Nút chỉ hiện khi `can_cancel` (máy chủ đã tính: còn `upcoming`/`active` và người gọi là người ủy quyền, người nhận, người tạo hoặc có `delegation.manage`). Lỗi 400 "Ủy quyền đã kết thúc hoặc đã hủy". Giao diện cũ có nút Hủy ngay trên dòng; `/ui` phải mở ngăn chi tiết. Trường `perm.cancel` mà `/ui` đang kiểm **không tồn tại** — chỉ dùng `can_cancel`. |
| 18 | Tạo ủy quyền | Chọn **Người nhận ủy quyền** (ô chọn cán bộ, có tìm, loại tài khoản đã ngừng) | POST /api/delegation · danh sách người: GET /api/directory/users (Node proxy) | **Có** — `UserSelect` dùng chung lấy người từ `GET /api/directory/users`, mặc định bỏ tài khoản đã ngừng, loại sẵn chính người ủy quyền | Bắt buộc. Máy chủ từ chối người đã ngừng hoạt động (400) và tự ủy quyền cho mình (400). |
| 19 | Tạo ủy quyền | **Tạo hộ**: ô "Người ủy quyền" chỉ hiện với người có quyền quản lý, mặc định là chính mình | POST /api/delegation `{ principal_id }` | **Có** | Hiện theo `meta.canManage`. Không có quyền mà gửi `principal_id` khác mình → 403. |
| 20 | Tạo ủy quyền | Ô **Từ** và **Đến** kiểu ngày-giờ; mặc định Từ = bây giờ, Đến = 17:30 ngày mai | POST /api/delegation `{ start_at, end_at }` | **Một phần** — có chế độ ngày-giờ qua ô "Chọn giờ cụ thể"; chưa đặt sẵn Từ = bây giờ và Đến = 17:30 ngày mai | Nhận `YYYY-MM-DDTHH:MM` hoặc `YYYY-MM-DD` (khi chỉ có ngày: bắt đầu 00:00:00, kết thúc 23:59:59). Bắt đầu trong quá khứ bị kéo về hiện tại. Tối đa 01 năm. |
| 21 | Tạo ủy quyền | Chọn **Phạm vi** (nhiều lựa chọn; mặc định chọn hết) | POST /api/delegation `{ scopes: [] }` | **Một phần** — chọn nhiều phạm vi theo `meta.scopes` nhưng mở hộp thoại là chưa chọn gì (không mặc định chọn hết) | Danh mục từ `meta.scopes`. `/ui` mặc định chỉ chọn 2/3 (thiếu `workflow`). Phải có ít nhất một. |
| 22 | Tạo ủy quyền | Ô **Ghi chú** (vd lý do vắng, cách liên hệ) | POST /api/delegation `{ note }` | **Có** | Tối đa 2000 ký tự. |
| 23 | Tạo ủy quyền | Đoạn giải thích trong hộp thoại: người nhận xử lý thay theo phạm vi, người ủy quyền vẫn xử lý được, lịch sử ghi "thay mặt", ủy quyền không chuyển tiếp | — | **Thiếu** | Viết lại bằng lời ngắn gọn, đặt đầu hộp thoại. |
| 24 | Tạo ủy quyền | Kiểm tra trước khi gửi (không chọn chính mình, Đến phải sau Từ) và hiển thị lỗi máy chủ | POST /api/delegation | **Có** — kiểm tự ủy quyền, Đến sau Từ, thiếu phạm vi; lỗi máy chủ (gồm 409) hiện ngay trong hộp thoại | Lỗi cần hiển thị rõ: **409** ủy quyền vòng tròn (B đang ủy quyền cho A cùng phạm vi, cùng thời gian); **409** đã có ủy quyền trùng cho cùng người nhận (gợi ý hủy cái cũ); 400 các lỗi dữ liệu. Nên hiện ngay trong hộp thoại, không chỉ thông báo nổi. |
| 25 | Tạo ủy quyền | Sau khi tạo: thông báo khác nhau theo kết quả (đã có hiệu lực ngay / sẽ có hiệu lực từ thời điểm bắt đầu) và hiện từng **cảnh báo** máy chủ trả về | POST /api/delegation → `{ id, state, warnings[] }` | **Có** — thông báo khác nhau theo `state`, `warnings` hiện thành dải riêng có nút "Đã hiểu" (đang dùng dải đỏ, nên đổi sang vàng) | `warnings` vd: người nhận cũng đang ủy quyền cho người khác trong thời gian này (ủy quyền không bắc cầu). Hiện dạng cảnh báo vàng, giữ lâu hơn thông báo thường. |
| 26 | Xuất | Nút **CSV** xuất danh sách theo bộ lọc đang chọn | GET /api/delegation?format=csv&scope=&status=&q= (Node proxy) | **Có** | Rust chuyển tiếp sang Node khi có `format`. Tải bằng yêu cầu có phiên đăng nhập (cùng nguồn). LỖI: nút "Excel" gọi `?format=xlsx`, nhưng Node chỉ xử lý `format === 'csv'` (`server/modules/delegation/index.js`) nên rơi xuống `res.json(rows)` — người dùng tải về một tệp `.xlsx` chứa JSON. Bỏ nút Excel hoặc bổ sung nhánh xlsx ở Node. |
| 27 | Điều hướng | Bộ lọc và tab nằm trên địa chỉ (`?scope=&status=&q=`); mở `?new=1` thì bật sẵn hộp thoại tạo (các phân hệ khác và thông báo dẫn về `/delegation?scope=received`, `/delegation?scope=mine`) | — | **Một phần** — tab (`?scope=`) và mã bản ghi (`?id=`) nằm trên địa chỉ, đọc được liên kết `/delegation?scope=received` và `/delegation?scope=mine` từ thông báo; chưa đưa `status`, `q`, `scope_code` lên địa chỉ và chưa hỗ trợ `?new=1` | Thông báo của máy chủ dùng liên kết `/delegation?scope=received` và `/delegation?scope=mine` — bộ định tuyến `/ui` phải đọc `scope` từ query. |
| 28 | Chân trang | Dòng nhắc quy tắc: không tự ủy quyền, không vòng tròn, người nhận không duyệt thay phiếu do chính mình lập | — | **Thiếu** | Chữ nhỏ, mờ, dưới bảng. |
| 29 | Trạng thái rỗng | Thông điệp rỗng khác nhau theo tab + nút tạo | — | **Một phần** — một thông điệp rỗng chung cho mọi tab (chỉ tách "có lọc / chưa có gì") kèm nút "Xóa bộ lọc"; chưa đổi lời theo tab, không có nút tạo trong trạng thái rỗng | `/ui` còn có nút "Xóa bộ lọc". |
| 30 | Chi tiết (chỉ có ở `/ui`) | Ngăn kéo chi tiết một ủy quyền | GET /api/delegation/{id} | **Có** — đã có giờ phút, phòng ban, người tạo, người hủy + thời điểm hủy; phân biệt 403 / 404 | Giao diện cũ không có màn chi tiết riêng. 403 nếu không liên quan và không có quyền quản lý; 404 nếu không tồn tại. Nên bổ sung: giờ phút, phòng ban, người tạo hộ, người hủy + thời điểm hủy. |

**Điều cần biết thêm về máy chủ**
- Toàn bộ 5 tuyến do Rust phục vụ: `GET/POST /api/delegation`, `GET /api/delegation/meta`, `GET /api/delegation/current`, `GET /api/delegation/{id}`, `POST /api/delegation/{id}/cancel`. **Không có** tuyến sửa (PUT) hay xóa (DELETE): muốn đổi thì hủy rồi tạo lại.
- Tài liệu `docs/lark/delegation.md` ghi các đường dẫn `PUT/DELETE /api/delegation/:id`, `/revoke`, `/active` — **các tuyến đó không tồn tại trong mã**; dùng `/cancel` và `/current`.
- Yêu cầu ghi (POST) phải kèm tiêu đề `X-Requested-With: qtdh` (chống CSRF) — `web/src/api/client.js` đã gắn sẵn.
- Cổng chung: tài khoản khách → 403 mã `GUEST_FORBIDDEN`; chưa đổi mật khẩu lần đầu → 403 mã `MUST_CHANGE_PASSWORD`; tài khoản hết hạn → 401. Hiển thị thông điệp máy chủ trả về thay vì "không tải được dữ liệu" chung chung.
- `GET /api/delegation` còn nhận `user_id` (lọc theo một người) và `scope_code` (lọc theo một phạm vi) — chưa giao diện nào dùng; hữu ích cho tab "Toàn cơ quan".
- Thứ tự máy chủ trả về: ủy quyền còn hiệu lực/sắp hiệu lực lên trước, rồi theo `start_at` giảm dần.
- Quyền `delegation.manage` mặc định gán cho vai trò `director` và `hr`.
- `/ui` hiện có chế độ xem mẫu (`auth.previewMode`) dùng dữ liệu cứng trong tệp — khi dựng lại nên bỏ dữ liệu giả, chỉ dùng dữ liệu máy chủ.

## 3. Màn hình và bố cục nên có

1. **Trang Ủy quyền (một trang duy nhất)**
   - *Đầu trang*: tiêu đề, mô tả một dòng, nút **CSV**, nút chính **Tạo ủy quyền**.
   - *Khối "Hiện tại"* (ẩn khi không có gì): xếp dọc ba loại thẻ —
     (a) "Bạn đang xử lý thay …" (viền màu nhấn) + huy hiệu phạm vi + ghi chú + các nút tắt sang Đề xuất / Nghỉ phép / Quy trình;
     (b) "Bạn đang ủy quyền cho …" (viền xanh lá) + nút **Hủy trước hạn**;
     (c) "Sắp có hiệu lực: …" (viền vàng, chữ nhỏ).
   - *Tab phạm vi*: Tôi ủy quyền · Tôi được ủy quyền · Toàn cơ quan (theo `canManage`). Tab đang chọn ghi lên địa chỉ.
   - *Thanh lọc*: ô tìm (gửi `q` lên máy chủ, có trễ gõ), ô chọn trạng thái (có "Đang và sắp hiệu lực"), số bản ghi ở bên phải. Ở tab Toàn cơ quan có thể thêm lọc theo người và theo phạm vi (`user_id`, `scope_code`).
   - *Bảng*: Người ủy quyền (ảnh + tên + phòng) · Người nhận (ảnh + tên + phòng) · Thời gian (hai dòng có giờ) · Phạm vi (huy hiệu màu + ghi chú + "Tạo hộ bởi") · Trạng thái (+ thông tin hủy) · nút **Hủy** trên dòng khi `can_cancel`.
   - *Chân trang*: dòng nhắc quy tắc.
2. **Hộp thoại Tạo ủy quyền** (cỡ lớn): đoạn giải thích → [Người ủy quyền — chỉ khi `canManage`] → Người nhận → Từ / Đến (ngày-giờ, có mặc định) → Phạm vi (ô đánh dấu, mặc định chọn hết) → Ghi chú. Vùng báo lỗi ngay trong hộp thoại cho lỗi 400/403/409.
3. **Hộp thoại Hủy ủy quyền**: nhắc lại "A ủy quyền cho B", ô lý do (không bắt buộc), nút xác nhận màu cảnh báo.
4. **Ngăn kéo Chi tiết** (tùy chọn, giữ từ `/ui` hiện tại): toàn bộ trường của một ủy quyền kể cả người tạo hộ, người hủy, thời điểm hủy; nút Hủy ở chân ngăn.
5. **Điện thoại (≤ 768px)**: bảng chuyển thành thẻ; khối "Hiện tại" đứng đầu; nút Tạo nổi ở góc.

## 4. Base / Lark có mà hệ thống CHƯA có (cả máy chủ lẫn giao diện)

Base không có ứng dụng Ủy quyền riêng (chức năng nằm rải ở các ứng dụng tài khoản, đề xuất, nghỉ phép), nên tài liệu đối chiếu lấy chuẩn là bản Node — máy chủ Rust đã ngang Node (≈95%). Các mục dưới đây lấy từ đặc tả kiểu Lark (`docs/lark/delegation.md`) và từ thực tế mã.

| Chức năng | Nguồn (Base app / Lark) | Mức cần | Ghi chú |
|---|---|---|---|
| Nhật ký các việc người nhận **đã xử lý thay mặt** trong thời gian ủy quyền, xem ngay tại chi tiết ủy quyền | Lark (đặc tả D1) | Cao | Máy chủ chưa có tuyến trả danh sách này; lịch sử "thay mặt" hiện chỉ nằm trong từng phiếu đề xuất/nghỉ phép/quy trình. Cần cho việc kiểm tra, giải trình sau khi đi công tác về. |
| Sửa ủy quyền đang chạy (gia hạn thời gian, đổi phạm vi) mà không phải hủy rồi tạo lại | Lark (đặc tả ghi PUT) | Vừa | Hiện chỉ có tạo và hủy. Gia hạn thêm vài ngày là tình huống hay gặp. |
| Ủy quyền theo **loại việc hẹp hơn** (vd chỉ một nhóm đề xuất, một quy trình cụ thể) thay vì cả phân hệ | Base (ủy quyền duyệt trong ứng dụng đề xuất) | Vừa | Hiện phạm vi chỉ có 3 mức phân hệ. |
| Tự đề nghị tạo ủy quyền khi đơn nghỉ phép/công tác được duyệt | Lark (phê duyệt khi vắng mặt) | Vừa | Có thể làm ở giao diện: sau khi đơn nghỉ được duyệt, gợi ý mở `/delegation?new=1` với thời gian điền sẵn. |
| Thẻ xác nhận / thu hồi gọn trên điện thoại | Lark (đặc tả D1) | Thấp | Thuần giao diện. |
| Xuất Excel (ngoài CSV) | Chuẩn Node | Thấp | Rust chuyển tiếp mọi `format` sang Node; bản Node chỉ thấy nhánh `csv` (cần kiểm `xlsx`). |

## 5. Thứ tự làm đề nghị

1. Sửa nguồn danh sách cán bộ trong form tạo sang `GET /api/directory/users` để người thường tạo được ủy quyền.
2. Dựng 3 tab phạm vi (`scope=mine|received|all`), đọc/ghi `scope`, `status`, `q` trên địa chỉ; ẩn "Toàn cơ quan" theo `meta.canManage`.
3. Dựng khối "Hiện tại" ở đầu trang với ba loại thẻ và các nút tắt sang Đề xuất / Nghỉ phép / Quy trình.
4. Đổi ô Từ/Đến sang ngày-giờ có mặc định; hiển thị giờ phút ở bảng và chi tiết.
5. Hoàn thiện form: tạo hộ (`principal_id`), đoạn giải thích, mặc định chọn đủ 3 phạm vi, báo lỗi 409 trong hộp thoại, hiện `warnings` và thông báo theo `state`.
6. Hoàn thiện bảng: tách hai cột người (ảnh + phòng), huy hiệu phạm vi màu, ghi chú, "Tạo hộ bởi", thông tin hủy, nút Hủy trên dòng.
7. Chuyển tìm kiếm và lọc trạng thái sang tham số máy chủ; thêm "Đang và sắp hiệu lực".
8. Thêm nút xuất CSV theo bộ lọc; hỗ trợ `?new=1`.
9. Bỏ dữ liệu mẫu cứng và phép kiểm `perm.cancel`; thêm dòng nhắc quy tắc ở chân trang; rà bố cục điện thoại.
