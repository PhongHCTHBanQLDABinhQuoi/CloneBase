# Lớp cấu hình — đo từ trình dựng quy trình của Base

> Đọc **29/12/2026** từ trang `Cài đặt` của một quy trình trong Base Workflow thật của Ban.
> Ghi **từ vựng tuỳ chọn** (Base cho cấu hình những gì), KHÔNG ghi giá trị Ban đã chọn,
> không ghi tên người, không ghi dữ liệu nghiệp vụ.

## Vì sao tệp này tồn tại

HCTH chỉ ra chỗ sai trong cách tôi đối chiếu: *"Workflow của Base chỉ là nơi cho các phần để
tôi kéo thả làm ra các quy trình đó, chứ ban đầu các quy trình đó không có."*

Đúng. Chụp màn hình một quy trình đã dựng xong thì vô nghĩa — vùng chính của nó còn trống.
Giá trị nằm ở **bảng tuỳ chọn** sinh ra nó. Đây là bảng đó.

## Mô hình quy trình của Base khác CloneBase ở gốc

| | Base Workflow | CloneBase Quy trình |
|---|---|---|
| Cách mô hình hoá | **Giai đoạn trên bảng Kanban** (kéo thả thẻ giữa cột) | **Bước tuyến tính** 1 → 2 → 3 |
| Trình dựng | Có | Có (`Tạo quy trình`: Thông tin · Các bước · Biểu mẫu · Quyền & tùy chọn · Mẫu email) |
| Rẽ nhánh Nếu / Ngược lại | Có | **Chưa** |
| Khối song song | Có | **Chưa** |

## 8 nhóm tuỳ chọn của một quy trình Base

| Nhóm | Tuỳ chọn | CloneBase |
|---|---|---|
| **Vai trò** | Người quản trị quy trình · Người giám sát · Quyền xem nhiệm vụ · Nhóm được xem · Nhóm được tạo nhiệm vụ | Có `Quyền & tùy chọn` — cần đối chiếu từng mục |
| **Tùy chỉnh quy trình** | ~18 công tắc (xem bảng dưới) | Một phần |
| **Hướng dẫn** | Mô tả chi tiết quy trình | Cần kiểm |
| **Lưu trữ nhiệm vụ** | Tự động / thủ công · điều kiện · lý do mặc định · bắt buộc nhập lý do | **Chưa thấy** |
| **Lịch làm việc** | Tính thời hạn theo **lịch làm việc riêng từng nhân viên** (3 tuỳ chọn, có cả xử lý khi nhân viên chưa có lịch) | **Chưa** — CloneBase tính theo lịch chung toàn cơ quan |
| **Hiển thị bảng** | Cách tải dữ liệu | Không áp dụng (chưa có bảng Kanban) |
| **Bộ đếm** | Mẫu `{counter}/{day}-{month}-{year}` · luôn cập nhật theo mẫu · thêm số 0 đứng đầu · số đếm hiện tại | Có bộ đếm — cần đối chiếu mẫu |
| **Webhook** | Theo **từng sự kiện**: `jobCreated`, `jobDone`, `jobFailed`, `jobForwarded`… | Cần kiểm |

### Nhóm "Tùy chỉnh quy trình" — chi tiết

Ghi chú việc đã hoàn thành · Chữ ký điện tử · Cho quản trị giai đoạn sửa công việc ·
Tuỳ chọn chỉnh sửa trường tuỳ chỉnh · Chặn xoá công việc sinh tự động · Cho sửa thời hạn ·
Cho xoá nhiệm vụ · Chặn cập nhật ở giai đoạn Hoàn thành/Thất bại · Tuỳ chọn hiển thị nhiệm vụ ·
Ảnh bìa · **In theo mẫu kèm mã QR** · **In tệp đính kèm với vị trí QR tuỳ chọn** ·
**Quy định vị trí mã QR** (Trên-Trái…) · In trường tuỳ chỉnh dạng tệp kèm QR ·
Cho xoá/sửa bình luận sau khi kết thúc · **Cấp số văn bản của Office** · Người trình văn bản cấp số

## Ba khoảng cách trong bảng đối chiếu thực ra nằm ở ĐÂY

| Mục đang ghi rời rạc | Thực ra là một tuỳ chọn của trình dựng quy trình |
|---|---|
| `docs` "Mã QR trên bản in" | 4 tuỳ chọn QR trong nhóm Tùy chỉnh quy trình |
| `esign` "Cấp số trong luồng ký" | "Cấp số văn bản của Office" + "Người trình văn bản cấp số" |
| `workflow`/`requests` "Luồng rẽ nhánh dạng cây" | Khác biệt mô hình gốc: giai đoạn Kanban vs bước tuyến tính |

Nghĩa là sửa ở tầng trình dựng thì **đóng được nhiều mục cùng lúc**, thay vì vá lẻ từng phân hệ.

## Hướng đã chốt

Không chép 22 quy trình thành dữ liệu cứng (Ban sẽ tắc khi cần quy trình thứ 23), cũng không
dựng lại toàn bộ không gian tuỳ chọn của Base (vô hạn). Mà: **dựng động cơ đủ rộng**, lấy
bảng tuỳ chọn trên làm thước đo độ rộng, rồi 22 quy trình hiện tại là dữ liệu đầu tiên chạy trên đó.

## Cấu hình CẤP GIAI ĐOẠN — và phát hiện quan trọng nhất

Một quy trình Base = **N giai đoạn + 2 giai đoạn kết**: `Done` ("Hoàn thành tất cả các giai
đoạn") và `Failed` ("Thất bại ở một giai đoạn bất kì"). Mỗi giai đoạn có 6 nhóm cấu hình:

| Nhóm | Tuỳ chọn |
|---|---|
| **Vai trò trong giai đoạn** | Người quản trị · Người thực thi · Người theo dõi |
| **Tùy chỉnh giai đoạn** | Cách giao nhiệm vụ tự động · SLA theo giờ để GIAO việc · Bắt buộc hoàn thành danh sách công việc · Yêu cầu đánh giá công việc · Bỏ người nhận giai đoạn trước khỏi người theo dõi · Cho phép giao lại nhiệm vụ |
| **Nhảy bước theo điều kiện** | *"Tự động bỏ qua hoặc chuyển đến các bước cụ thể trong quy trình dựa trên điều kiện"* |
| **Thời hạn** | Thời gian hoàn thành (giờ) · ai được sửa hạn (giai đoạn trước / hiện tại) · Bỏ qua Chủ nhật · Giữ nguyên SLA khi di chuyển nhiệm vụ |
| **Hướng dẫn** | Người thực thi cần làm gì để hoàn thành giai đoạn |
| **Danh sách công việc** | Công việc mặc định (danh sách kiểm) người thực thi phải làm |

### Rẽ nhánh của Base KHÔNG phải cây kéo thả

Đây là chỗ tôi hiểu sai lúc trước, và nó làm công việc **nhỏ đi nhiều**.

Tôi vẫn mô tả khoảng cách là *"luồng rẽ nhánh dạng cây, khối song song"*, tưởng phải dựng một
khung vẽ kéo thả. Đo thật thì Base làm rẽ nhánh bằng **danh sách luật trên từng giai đoạn**:
“Nhảy bước theo điều kiện — tự động bỏ qua hoặc chuyển đến các bước cụ thể dựa trên điều kiện”.

Nghĩa là mô hình **bước tuyến tính của CloneBase không phải làm lại**. Chỉ cần thêm vào mỗi bước
một danh sách luật `điều kiện → nhảy tới bước X / bỏ qua`. CloneBase vốn đã có cơ chế bỏ qua bước
(tôi đã thấy phiếu ĐX-2026-0001 ghi *"Bỏ qua: Trùng người duyệt bước trước"*) — chỗ thiếu là cho
**người cấu hình tự đặt điều kiện**, thay vì điều kiện đóng cứng trong mã.

| | Tưởng là | Đo ra |
|---|---|---|
| Rẽ nhánh | Dựng lại thành khung vẽ cây, kéo thả | Thêm danh sách luật nhảy bước trên bước sẵn có |
| Công sức | Viết lại cả động cơ | Thêm một bảng luật + bộ tính điều kiện |

### Hai chỗ khác CloneBase chưa có, lộ ra ở cấp giai đoạn

- **SLA để GIAO việc**, tách khỏi SLA để **LÀM XONG** việc. CloneBase mới có loại thứ hai.
- **Danh sách công việc mặc định theo giai đoạn** — mỗi bước kèm sẵn danh sách kiểm.
  CloneBase có danh sách kiểm ở Công việc, chưa gắn vào bước của quy trình.
## ĐÍNH CHÍNH — tôi suýt làm lại thứ đã có sẵn

Sau khi đo Base xong, tôi đọc mã CloneBase để lên danh sách việc. Kết quả phủ định chính kế
hoạch tôi vừa viết ở trên. Ghi lại nguyên văn vì đây là cái sai đáng tiền nhất hôm nay.

`web/src/views/workflow/WfStepEditor.vue` — trình sửa bước của Quy trình — **đã có sẵn ba loại
luật theo điều kiện trên mỗi bước**:

| Mục trong trình dựng CloneBase | Đối ứng bên Base |
|---|---|
| **Tự chuyển bước theo điều kiện** (`jumps`: điều kiện → chuyển tới bước nào) | Chính là "Nhảy bước theo điều kiện" |
| **Giao người theo điều kiện** (`assign_rules`) | Base không thấy có ở cấp giai đoạn |
| **Thời hạn theo điều kiện** (`sla_rules`, số ngày làm việc) | Base chỉ có một thời hạn cố định |

Và bộ soạn điều kiện `WfCondEditor.vue` hỗ trợ **nhiều nhóm điều kiện**, có chế độ ghép giữa các
nhóm (tất cả / bất kỳ) — `workflow/kit.rs:1029`. Giai đoạn Base tôi mở ra ghi "0 điều kiện" và
là danh sách phẳng. **Chỗ này CloneBase rộng hơn Base.**

Phía Đề xuất cũng vậy: `requests/flow.rs:26` có sẵn ba chế độ bước —
`sequential` (tuần tự), **`parallel` (song song – tất cả cùng nhận, phải đồng ý hết)**,
`any` (một người bất kỳ đồng ý là đủ). Và `RequestTypeEditorView.vue:160-181` cho người cấu hình
đặt điều kiện cho bước ngay trên giao diện.

Nghĩa là **cả rẽ nhánh lẫn khối song song đều đã có**. Mục "Luồng rẽ nhánh dạng cây, khối song
song — Chờ HCTH quyết" trong bảng khoảng cách là **ghi sai**, phải bỏ.

Nếu không đọc mã trước, tôi đã bỏ vài ngày dựng lại một động cơ đang chạy.

## Vậy còn thiếu thật những gì

Đo cả hai chiều rồi, danh sách rút xuống còn **ba mục**, đều nhỏ và rõ:

| Thiếu | Ở đâu | Ghi chú |
|---|---|---|
| **Chế độ bước song song** cho phân hệ **Quy trình** | `workflow/` | Đề xuất đã có (`STEP_MODES`), Quy trình chưa. Bê mô hình sẵn sang |
| **SLA để GIAO việc**, tách khỏi SLA để **LÀM XONG** việc | cả hai | Base có hai loại, CloneBase mới có loại thứ hai |
| **Lưu trữ nhiệm vụ** (tự động/thủ công, điều kiện, lý do bắt buộc) | cả hai | Chưa có |

Hai mục nữa thuộc diện cân nhắc, không nhất thiết làm:

- ~~Tra cứu sang Bảng dữ liệu~~ — **ĐÃ CÓ**: loại trường `table_ref`. Xem đính chính cuối tệp.
- **Bảo mật cấp trường** (ẩn/khóa từng trường theo người). CloneBase chưa có.
- **Thời hạn theo lịch làm việc riêng từng nhân viên** — phụ thuộc app `schedule` chưa dựng.

### Loại trường: CloneBase đã đủ, có phần hơn

| | Có |
|---|---|
| Base (theo tài liệu chính thức) | số nguyên, số thập phân, văn bản, ngày giờ, lựa chọn, tệp, **bảng** (cột có kiểu riêng, cột tính Tổng), **công thức** (`$bảng.cột.sum`, toán tử + − × ÷, hàm Excel cơ bản), tra cứu Base Table |
| CloneBase (đếm lại 29/12 từ `workflow/fields.rs:12`) | **20 loại**: `text` `textarea` `richtext` `int` `float` `number` `currency` `money` `date` `datetime` `select` `select_multi` `checkbox` `user` `users` `file` `title` **`table`** **`formula`** **`table_ref`** |

**ĐÍNH CHÍNH 29/12 (lần thứ năm).** Bản đầu tôi ghi CloneBase có 12 loại và "thiếu duy nhất
tra cứu sang Bảng dữ liệu". Sai cả hai vế. Đếm bằng grep chuỗi trong một phần tệp nên hụt;
đọc thẳng `field_types()` thì ra **20 loại**, và **`table_ref` — "Từ bảng dữ liệu" — chính là
lookup**, đã cài đặt thật: 19 chỗ trong Rust, 9 trong giao diện, có `table_id`, nhãn, kiểm tra,
so sánh (`requests/fields.rs:1015, 1144, 1517, 1599`).

**Lớp loại trường KHÔNG thiếu gì so với Base.** CloneBase còn tách riêng `money`, `currency`,
`users`, `richtext`, `title` mà Base không tách.
## Còn phải đo

Trang này mới là cấu hình **cấp quy trình**. Chưa đo: cấu hình **cấp giai đoạn** (mỗi giai đoạn
có người phụ trách, thời hạn, điều kiện chuyển tiếp gì) và **bảng loại trường** của biểu mẫu.
Đã đo xong **cấp giai đoạn** (ở trên). Còn lại: **bảng loại trường** của biểu mẫu — cấu hình
trường không nằm trong trang Cài đặt của quy trình, phải tìm ở chỗ khác. Đó là phần cuối cùng
cần đo trước khi bắt tay làm.

