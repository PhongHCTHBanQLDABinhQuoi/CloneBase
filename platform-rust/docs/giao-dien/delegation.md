# Giao diện `delegation` — Ủy quyền : đối chiếu cũ ↔ `/ui` ↔ API

> Tệp cũ: public/js/modules/delegation.js (140 dòng) · Tệp mới: platform-rust/web/src/views/DelegationView.vue (417 dòng) · Ngày lập: 24/12/2026

## 1. Tóm tắt
- Số chức năng (dòng bảng mục 2): 30 · `/ui` đã Có: 7 · Một phần: 12 · Thiếu: 11  → mức phủ ≈ 43% (Có = 1, Một phần = 0,5)
- **Không có 3 tab phạm vi** "Tôi ủy quyền / Tôi được ủy quyền / Toàn cơ quan". `/ui` gọi `GET /api/delegation` không kèm `scope`, nên người có quyền `delegation.manage` **không xem được toàn cơ quan**, và người thường không tách được việc mình giao với việc mình nhận.
- **Người thường không chọn được người nhận ủy quyền**: form tạo lấy danh sách cán bộ từ `GET /api/_platform/users` (đòi quyền `admin.users.view`) → gặp 403 thì danh sách rỗng. Phải đổi sang `GET /api/directory/users`.
- **Mất giờ phút**: form chỉ nhập ngày (không giờ), bảng và chi tiết cắt còn `dd/mm/yyyy`. Ủy quyền thật có hiệu lực theo giờ (vd đến 17:30), giao diện cũ hiển thị và nhập đủ giờ.
- **Mất khối "đang hiệu lực" ở đầu trang**: thẻ "Bạn đang xử lý thay ông/bà A đến …" kèm nút nhảy thẳng tới Đề xuất chờ duyệt / Đơn nghỉ chờ duyệt / Phiếu quy trình chờ xử lý — đây là thứ người nhận ủy quyền cần nhất.
- Thiếu tạo hộ (chọn người ủy quyền khi có quyền quản lý), thiếu xuất CSV, thiếu hiển thị cảnh báo (`warnings`) và trạng thái `upcoming` sau khi tạo, thiếu "Tạo hộ bởi…", thiếu người hủy + thời điểm hủy.
- Tìm kiếm và lọc trạng thái đang làm **phía trình duyệt** trên dữ liệu đã tải (so khớp cả chuỗi JSON), không dùng tham số `q`, `status` của máy chủ; thiếu lựa chọn "Đang và sắp hiệu lực" (`status=open`).

## 2. Bảng chức năng (theo giao diện cũ)

| # | Nhóm / màn hình | Chức năng (người dùng làm được gì) | API (METHOD đường-dẫn) | `/ui` | Ghi chú cho người dựng |
|---|---|---|---|---|---|
| 1 | Đầu trang | Tiêu đề "Ủy quyền", dòng mô tả, nút **Tạo ủy quyền** | — | **Có** | `/ui` có thêm nút "Tải lại". |
| 2 | Khối đang hiệu lực (đầu trang) | Thẻ "Bạn đang **xử lý thay** <người ủy quyền> đến <giờ ngày>" + huy hiệu phạm vi + ghi chú | GET /api/delegation/current | **Một phần** (chỉ gộp chung vào tab "Đang hiệu lực", không có thẻ nổi bật, không phân biệt nhận/giao) | Trả `{ given: [...], received: [...] }`. Lọc `state === 'active'` trong `received`. Viền trái màu nhấn. |
| 3 | Khối đang hiệu lực | Nút tắt tới nơi xử lý thay theo từng phạm vi: `requests` → "Đề xuất chờ duyệt" (`/requests?scope=todo`), `timeoff` → "Đơn nghỉ chờ duyệt" (`/timeoff?scope=approve`), `workflow` → "Phiếu quy trình chờ xử lý" (`/workflow?scope=mine`) | — (điều hướng) | **Thiếu** | Chỉ hiện nút cho phạm vi có trong `d.scopes`. |
| 4 | Khối đang hiệu lực | Thẻ "Bạn đang **ủy quyền cho** <người nhận> đến …" + nút **Hủy trước hạn** ngay trên thẻ | GET /api/delegation/current · POST /api/delegation/{id}/cancel | **Một phần** (có trong tab, hủy phải mở ngăn chi tiết) | Lọc `state === 'active'` trong `given`; nút chỉ hiện khi `can_cancel`. |
| 5 | Khối đang hiệu lực | Dòng "Sắp có hiệu lực: A ủy quyền cho B, từ … đến …" | GET /api/delegation/current | **Một phần** (bản ghi `upcoming` bị xếp chung dưới nhãn tab "Đang hiệu lực") | `/current` trả cả bản ghi chưa đến giờ (`state: 'upcoming'`). Đừng đếm chúng là "đang hiệu lực". |
| 6 | Tab phạm vi | Tab **Tôi ủy quyền** (mặc định) | GET /api/delegation?scope=mine | **Thiếu** | `/ui` chỉ có "Tất cả" và "Đang hiệu lực". |
| 7 | Tab phạm vi | Tab **Tôi được ủy quyền** | GET /api/delegation?scope=received | **Thiếu** | Trạng thái rỗng riêng: "Chưa có ai ủy quyền cho bạn". |
| 8 | Tab phạm vi | Tab **Toàn cơ quan** — chỉ hiện khi có quyền quản lý | GET /api/delegation?scope=all | **Thiếu** | Ẩn/hiện theo `meta.canManage` (GET /api/delegation/meta). Không có quyền mà gọi → 403 "Bạn không có quyền xem toàn bộ ủy quyền". |
| 9 | Bộ lọc | Tìm theo tên người ủy quyền, người nhận, ghi chú | GET /api/delegation?q= | **Một phần** (lọc phía trình duyệt trên JSON, không gửi `q`) | Máy chủ tìm trong `principal_name`, `delegate_name`, `note`. Tối đa 2000 dòng một lần. |
| 10 | Bộ lọc | Lọc trạng thái: Mọi trạng thái / **Đang và sắp hiệu lực** (`open`) / Chưa đến hiệu lực (`upcoming`) / Đang hiệu lực (`active`) / Đã hết hạn (`expired`) / Đã hủy (`cancelled`) | GET /api/delegation?status= | **Một phần** (lọc phía trình duyệt, thiếu `open`) | Nhãn trạng thái lấy từ `meta.statuses`. |
| 11 | Bộ lọc | Hiện số bản ghi "N ủy quyền" | — | **Có** | `/ui` thể hiện bằng 4 ô thống kê. Lưu ý "Tôi ủy quyền / Tôi được nhận" đang đếm trên danh sách đã tải, không phải số thật theo phạm vi. |
| 12 | Bảng danh sách | Cột **Người ủy quyền** và cột **Người nhận ủy quyền**: ảnh đại diện + họ tên + tên phòng | GET /api/delegation | **Một phần** (gộp một cột, không ảnh, không phòng) | Trường: `principal_id`, `principal_name`, `principal_department_name`, `delegate_id`, `delegate_name`, `delegate_department_name`. |
| 13 | Bảng danh sách | Cột **Thời gian** có giờ phút: "08:00 14/12/2026 — đến 17:30 18/12/2026" | GET /api/delegation | **Một phần** (cắt còn ngày) | `start_at`, `end_at` dạng `YYYY-MM-DD HH:MM:SS`. |
| 14 | Bảng danh sách | Cột **Phạm vi**: huy hiệu màu theo phạm vi (đề xuất tím, nghỉ phép cam, quy trình xanh) + dòng ghi chú bên dưới | GET /api/delegation · GET /api/delegation/meta | **Một phần** (chữ thường nối dấu phẩy, ghi chú chỉ thấy khi mở chi tiết) | `scopes` là mảng mã (`requests`/`timeoff`/`workflow`); tên hiển thị lấy từ `meta.scopes` (đối tượng mã → tên). |
| 15 | Bảng danh sách | Dòng "Tạo hộ bởi <tên>" khi người tạo khác người ủy quyền | GET /api/delegation | **Thiếu** | So `created_by !== principal_id`, hiện `created_by_name`. |
| 16 | Bảng danh sách | Cột **Trạng thái** + với bản ghi đã hủy: người hủy, thời điểm hủy, lý do hủy | GET /api/delegation | **Một phần** (có nhãn trạng thái; lý do chỉ ở ngăn chi tiết; thiếu người hủy và thời điểm) | `state` (máy chủ tính: `upcoming`/`active`/`expired`/`cancelled`), `cancelled_by_name`, `cancelled_at`, `cancel_reason`. Dùng `state`, không dùng `status` (cột `status` chỉ có `active`/`cancelled`). |
| 17 | Hủy | Hủy ủy quyền, nhập lý do (không bắt buộc), xác nhận | POST /api/delegation/{id}/cancel `{ reason }` | **Có** | Nút chỉ hiện khi `can_cancel` (máy chủ đã tính: còn `upcoming`/`active` và người gọi là người ủy quyền, người nhận, người tạo hoặc có `delegation.manage`). Lỗi 400 "Ủy quyền đã kết thúc hoặc đã hủy". Giao diện cũ có nút Hủy ngay trên dòng; `/ui` phải mở ngăn chi tiết. Trường `perm.cancel` mà `/ui` đang kiểm **không tồn tại** — chỉ dùng `can_cancel`. |
| 18 | Tạo ủy quyền | Chọn **Người nhận ủy quyền** (ô chọn cán bộ, có tìm, loại tài khoản đã ngừng) | POST /api/delegation · danh sách người: GET /api/directory/users (Node proxy) | **Một phần** (đang lấy người từ `/api/_platform/users` — cần quyền quản trị, người thường nhận 403 và danh sách rỗng) | Bắt buộc. Máy chủ từ chối người đã ngừng hoạt động (400) và tự ủy quyền cho mình (400). |
| 19 | Tạo ủy quyền | **Tạo hộ**: ô "Người ủy quyền" chỉ hiện với người có quyền quản lý, mặc định là chính mình | POST /api/delegation `{ principal_id }` | **Thiếu** | Hiện theo `meta.canManage`. Không có quyền mà gửi `principal_id` khác mình → 403. |
| 20 | Tạo ủy quyền | Ô **Từ** và **Đến** kiểu ngày-giờ; mặc định Từ = bây giờ, Đến = 17:30 ngày mai | POST /api/delegation `{ start_at, end_at }` | **Một phần** (chỉ ngày, không giờ, không mặc định) | Nhận `YYYY-MM-DDTHH:MM` hoặc `YYYY-MM-DD` (khi chỉ có ngày: bắt đầu 00:00:00, kết thúc 23:59:59). Bắt đầu trong quá khứ bị kéo về hiện tại. Tối đa 01 năm. |
| 21 | Tạo ủy quyền | Chọn **Phạm vi** (nhiều lựa chọn; mặc định chọn hết) | POST /api/delegation `{ scopes: [] }` | **Có** | Danh mục từ `meta.scopes`. `/ui` mặc định chỉ chọn 2/3 (thiếu `workflow`). Phải có ít nhất một. |
| 22 | Tạo ủy quyền | Ô **Ghi chú** (vd lý do vắng, cách liên hệ) | POST /api/delegation `{ note }` | **Có** | Tối đa 2000 ký tự. |
| 23 | Tạo ủy quyền | Đoạn giải thích trong hộp thoại: người nhận xử lý thay theo phạm vi, người ủy quyền vẫn xử lý được, lịch sử ghi "thay mặt", ủy quyền không chuyển tiếp | — | **Thiếu** | Viết lại bằng lời ngắn gọn, đặt đầu hộp thoại. |
| 24 | Tạo ủy quyền | Kiểm tra trước khi gửi (không chọn chính mình, Đến phải sau Từ) và hiển thị lỗi máy chủ | POST /api/delegation | **Một phần** (chỉ kiểm thiếu trường; lỗi máy chủ hiện qua thông báo nổi) | Lỗi cần hiển thị rõ: **409** ủy quyền vòng tròn (B đang ủy quyền cho A cùng phạm vi, cùng thời gian); **409** đã có ủy quyền trùng cho cùng người nhận (gợi ý hủy cái cũ); 400 các lỗi dữ liệu. Nên hiện ngay trong hộp thoại, không chỉ thông báo nổi. |
| 25 | Tạo ủy quyền | Sau khi tạo: thông báo khác nhau theo kết quả (đã có hiệu lực ngay / sẽ có hiệu lực từ thời điểm bắt đầu) và hiện từng **cảnh báo** máy chủ trả về | POST /api/delegation → `{ id, state, warnings[] }` | **Thiếu** | `warnings` vd: người nhận cũng đang ủy quyền cho người khác trong thời gian này (ủy quyền không bắc cầu). Hiện dạng cảnh báo vàng, giữ lâu hơn thông báo thường. |
| 26 | Xuất | Nút **CSV** xuất danh sách theo bộ lọc đang chọn | GET /api/delegation?format=csv&scope=&status=&q= (Node proxy) | **Thiếu** | Rust chuyển tiếp sang Node khi có `format`. Tải bằng yêu cầu có phiên đăng nhập (cùng nguồn). |
| 27 | Điều hướng | Bộ lọc và tab nằm trên địa chỉ (`?scope=&status=&q=`); mở `?new=1` thì bật sẵn hộp thoại tạo (các phân hệ khác và thông báo dẫn về `/delegation?scope=received`, `/delegation?scope=mine`) | — | **Thiếu** | Thông báo của máy chủ dùng liên kết `/delegation?scope=received` và `/delegation?scope=mine` — bộ định tuyến `/ui` phải đọc `scope` từ query. |
| 28 | Chân trang | Dòng nhắc quy tắc: không tự ủy quyền, không vòng tròn, người nhận không duyệt thay phiếu do chính mình lập | — | **Thiếu** | Chữ nhỏ, mờ, dưới bảng. |
| 29 | Trạng thái rỗng | Thông điệp rỗng khác nhau theo tab + nút tạo | — | **Có** | `/ui` còn có nút "Xóa bộ lọc". |
| 30 | Chi tiết (chỉ có ở `/ui`) | Ngăn kéo chi tiết một ủy quyền | GET /api/delegation/{id} | **Có** | Giao diện cũ không có màn chi tiết riêng. 403 nếu không liên quan và không có quyền quản lý; 404 nếu không tồn tại. Nên bổ sung: giờ phút, phòng ban, người tạo hộ, người hủy + thời điểm hủy. |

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
