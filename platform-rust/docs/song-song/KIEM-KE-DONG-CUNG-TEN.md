# Kiểm kê các chỗ còn đóng cứng tên cơ quan

Đo lại ngày 30/12/2026 trên `main`: **71 chỗ** trong **36 tệp mã sản phẩm**, trải **20 phân hệ**.

> ### ℹ️ Tiến độ gỡ đến ngày 31/12/2026 (Đợt dài 9 — **CHƯA XONG HẲN**)
> - Từ **71 chỗ** ban đầu: **đợt 1 gỡ 22**, **đợt 2 gỡ 24**, **đợt 3 gỡ 13 phân hệ cuối** (merge
>   `0163262`, 31/12 02:38; tổng ghi nhận 3 đợt = **`59`**, phần chênh `12` gồm các chỗ cố ý giữ lại
>   như `gpmb/config.rs` / câu chữ luật và cần đối chiếu chi tiết — *không tự bù tròn thành 71*).
> - **Phát hiện mới cần Đợt 4:** phép đo tại `0163262` ghi nhận **`88` dòng mã thật còn chứa
>   `"Phòng HCTH"`** (`11` thông báo lỗi, vài dòng là chính luật đổi tên, và **`~76` thông báo gửi
>   người dùng** chưa gỡ). Vì vậy **KHÔNG ghi là đã gỡ xong**.
> - Bảng kiểm kê chi tiết bên dưới giữ nguyên ảnh chụp gốc **71 chỗ** để đối chiếu (lane Thiết kế
>   không mở mã `crates/` để sửa từng dòng).

> ### ⚠️ Bản đầu của tài liệu này ghi **86 chỗ** — sai, và tuyến gỡ đóng cứng đợt 1 phát hiện ra.
> Bộ lọc đầu chỉ loại tệp có chữ `test` trong **đường dẫn**. Nó **không** loại khối `#[cfg(test)]`
> nằm **bên trong** tệp sản phẩm, cũng không loại dòng chú thích. Đếm lại đúng cách thì bỏ ra
> **12 chỗ** trong `#[cfg(test)]` và **3 chỗ** là chú thích.
>
> Bài học: đếm bằng tên tệp thì dễ, nhưng mã kiểm thử **sống chung tệp** với mã sản phẩm trong Rust.
> Đếm kiểu đó sẽ luôn thổi số lên.

Tìm bằng: `Bình Quới`, `Ban Giám đốc`, `UBND phường`, `"HCTH"`.

> **Đây là chặn thật của định hướng "cái bàn bán được cho cơ quan khác".** Mỗi chỗ ở đây là một chỗ
> cơ quan thứ hai sẽ thấy tên Ban QLDA ĐTXD phường Bình Quới trên văn bản của chính họ.

## Kết quả sau ba đợt (30/12/2026)

Danh sách bên dưới là **ảnh chụp trước khi vá**, giữ để tra lại; số dòng đã xê dịch. `cau_hinh.rs:9`
đã bỏ khỏi bảng: đó là hằng `DIA_DANH_MAC_DINH`, tức chỗ **khai** giá trị mặc định, không phải chỗ
đóng cứng cần gỡ (cũng vì vậy `cau_hinh` không nằm trong mảng phân hệ của phép quét).

Phép quét `khong_dong_cung_ten_co_quan_dang_chuoi_doc_lap` phủ 19 phân hệ. Nó chỉ chặn "Bình Quới",
"BÌNH QUỚI", "Chủ tịch UBND" và `"HCTH"`.

### Cố ý không gỡ ở đợt 3

| Chỗ | Vì sao |
|---|---|
| `gpmb/config.rs`, danh mục phường `it("BQ", "Bình Quới")` | Danh mục mặc định mà hồ sơ hộ dân tham chiếu: nhập Excel khớp theo nó, địa chỉ dựng từ nó. Nằm trong đường xử lý dữ liệu người dân. Cơ quan khác sửa ở màn hình danh mục. |
| `gpmb/config.rs`, khu phố `KP17`–`KP19` (cùng loại, phép quét không bắt) | Như trên. |
| `gpmb/config.rs`, bước "Chủ tịch UBND ban hành quyết định thu hồi đất" | Câu chữ thẩm quyền theo luật, không phải tên cơ quan. |

### Đợt 3 đổi gì khi ĐÃ đặt cấu hình (chưa đặt thì không đổi)

| Khoá | Chỗ đổi theo |
|---|---|
| `org.name` | Chủ đầu tư mặc định của dự án mới (`ipm`). |
| `org.place` | Địa danh trên mẫu chứng nhận (`training`), căn cứ danh mục khu phố (`gpmb`), căn cứ lương tối thiểu vùng (`payroll`, chỉ chữ, không đổi số), dòng minh hoạ của tệp mẫu ứng viên (`recruit`). |
| `org.leadership` | Lỗi xét sáng kiến (`news`), tên quyền `gpmb.finance` (chỉ lúc gieo lần đầu; bản đã cài giữ tên cũ). |
| `docs.tl_dept_code` | Mã phòng trong tệp mẫu nhập tài sản khi chưa khai phòng nào (`assets`). |
| `automation.config.office_dept_code` (**mới**, mặc định `HCTH`) | **Đây là logic, không phải hiển thị**: phòng có trưởng phòng nhận mẫu quy tắc "văn bản đến khẩn". |

### Còn nợ, ngoài kiểm kê (cơ quan khác vẫn thấy)

- Số quyết định của Ban trong căn cứ (`QĐ …/QĐ-BQLDA-HCTH`) ở `gpmb`, `attendance`, `timeoff`.
- "Cần HCTH xác nhận" trong chú thích căn cứ pháp lý (`ipm`, `training`, `recruit`, `gpmb`).
- "Ban Giám đốc" trong mẫu gieo `workflow/base-templates.json`, `requests/base_types.json`.
- `org.leadership`, `org.office_name`, `automation.config` chưa đặt được từ màn hình quản trị.
- Giao diện `web/src` còn viết cứng "Phòng HCTH" ở các màn tài sản, chấm công, hồ sơ nhân sự, KPI, hội nhập.
- "Lưu: VT, HCTH" trong mẫu trả lời đơn thư (`citizen/tpl.rs`), ký hiệu mặc định `BQLDA-HCTH`.

## Đợt 4: thông báo "Phòng HCTH" (31/12/2026)

Thông báo, lỗi, ghi chú lịch sử sinh lúc chạy lấy tên qua `cau_hinh::phong_hc`: `org.office_name` →
"Bộ phận hành chính" nếu `org.name` đã đổi → "Phòng HCTH". Chưa đặt gì thì chữ như cũ. Chữ đã ghi vào
CSDL trước đó giữ nguyên.

Phép thử `khong_dong_cung_phong_hcth_giua_cau` chặn chữ "phòng HCTH" giữa câu; chỗ cố ý giữ và lý do
nằm trong danh sách `GIU` ngay trên nó (`platform-core/src/cau_hinh.rs`).

## Chia việc theo phân hệ (để các tuyến không giẫm chân nhau)

| Phân hệ | Số chỗ | Số tệp |
|---|---:|---:|
| `account` | 5 | 1 |
| `assets_http` | 1 | 1 |
| `automation` | 1 | 1 |
| `gpmb` | 4 | 2 |
| `kpi` | 10 | 3 |
| `recruit` | 2 | 2 |
| `tables_http` | 1 | 1 |
| `training` | 3 | 2 |
| `attendance` | 2 | 1 |
| `citizen` | 5 | 3 |
| `docs` | 7 | 5 |
| `esign` | 5 | 1 |
| `ipm` | 1 | 1 |
| `meetings` | 8 | 3 |
| `news` | 1 | 1 |
| `payroll` | 3 | 2 |
| `requests` | 1 | 1 |
| `timeoff` | 6 | 3 |
| `workflow` | 4 | 1 |

## Chi tiết

### `account` — 5 chỗ

- `platform-rust/crates/platform-web/src/account.rs:180`
- `platform-rust/crates/platform-web/src/account.rs:206`
- `platform-rust/crates/platform-web/src/account.rs:207`
- `platform-rust/crates/platform-web/src/account.rs:208`
- `platform-rust/crates/platform-web/src/account.rs:533`

### `assets_http` — 1 chỗ

- `platform-rust/crates/platform-web/src/assets_http.rs:1620`

### `automation` — 1 chỗ

- `platform-rust/crates/platform-web/src/automation.rs:1524`

### `gpmb` — 4 chỗ

- `platform-rust/crates/platform-web/src/gpmb.rs:389`
- `platform-rust/crates/platform-web/src/gpmb/config.rs:28`
- `platform-rust/crates/platform-web/src/gpmb/config.rs:53`
- `platform-rust/crates/platform-web/src/gpmb/config.rs:89`

### `kpi` — 10 chỗ

- `platform-rust/crates/platform-web/src/kpi.rs:41`
- `platform-rust/crates/platform-web/src/kpi.rs:1359`
- `platform-rust/crates/platform-web/src/kpi.rs:1415`
- `platform-rust/crates/platform-web/src/kpi.rs:1421`
- `platform-rust/crates/platform-web/src/kpi/annual.rs:602`
- `platform-rust/crates/platform-web/src/kpi/annual.rs:623`
- `platform-rust/crates/platform-web/src/kpi/annual.rs:978`
- `platform-rust/crates/platform-web/src/kpi/quarter.rs:211`
- `platform-rust/crates/platform-web/src/kpi/quarter.rs:731`
- `platform-rust/crates/platform-web/src/kpi/quarter.rs:785`

### `recruit` — 2 chỗ

- `platform-rust/crates/platform-web/src/recruit.rs:833`
- `platform-rust/crates/platform-web/src/recruit/campaign.rs:761`

### `tables_http` — 1 chỗ

- `platform-rust/crates/platform-web/src/tables_http.rs:1706`

### `training` — 3 chỗ

- `platform-rust/crates/platform-web/src/training.rs:68`
- `platform-rust/crates/platform-web/src/training.rs:195`
- `platform-rust/crates/platform-web/src/training/http.rs:1469`

### `attendance` — 2 chỗ

- `platform-rust/crates/platform-web/src/attendance/r_ext.rs:1063`
- `platform-rust/crates/platform-web/src/attendance/r_ext.rs:1064`

### `citizen` — 5 chỗ

- `platform-rust/crates/platform-web/src/citizen/consts.rs:159`
- `platform-rust/crates/platform-web/src/citizen/public.rs:67`
- `platform-rust/crates/platform-web/src/citizen/public.rs:69`
- `platform-rust/crates/platform-web/src/citizen/tpl.rs:169`
- `platform-rust/crates/platform-web/src/citizen/tpl.rs:251`

### `docs` — 7 chỗ

- `platform-rust/crates/platform-web/src/docs/import.rs:142`
- `platform-rust/crates/platform-web/src/docs/meta.rs:41`
- `platform-rust/crates/platform-web/src/docs/print.rs:175`
- `platform-rust/crates/platform-web/src/docs/print.rs:176`
- `platform-rust/crates/platform-web/src/docs/reports.rs:355`
- `platform-rust/crates/platform-web/src/docs/send.rs:289`
- `platform-rust/crates/platform-web/src/docs/send.rs:290`

### `esign` — 5 chỗ

- `platform-rust/crates/platform-web/src/esign/ext.rs:326`
- `platform-rust/crates/platform-web/src/esign/ext.rs:718`
- `platform-rust/crates/platform-web/src/esign/ext.rs:719`
- `platform-rust/crates/platform-web/src/esign/ext.rs:764`
- `platform-rust/crates/platform-web/src/esign/ext.rs:765`

### `ipm` — 1 chỗ

- `platform-rust/crates/platform-web/src/ipm/projects.rs:151`

### `meetings` — 8 chỗ

- `platform-rust/crates/platform-web/src/meetings/extra.rs:572`
- `platform-rust/crates/platform-web/src/meetings/extra.rs:583`
- `platform-rust/crates/platform-web/src/meetings/extra.rs:584`
- `platform-rust/crates/platform-web/src/meetings/extra.rs:638`
- `platform-rust/crates/platform-web/src/meetings/extra.rs:668`
- `platform-rust/crates/platform-web/src/meetings/series.rs:13`
- `platform-rust/crates/platform-web/src/meetings/series_api.rs:1709`
- `platform-rust/crates/platform-web/src/meetings/series_api.rs:1710`

### `news` — 1 chỗ

- `platform-rust/crates/platform-web/src/news/posts.rs:1089`

### `payroll` — 3 chỗ

- `platform-rust/crates/platform-web/src/payroll/cfg.rs:27`
- `platform-rust/crates/platform-web/src/payroll/svc.rs:733`
- `platform-rust/crates/platform-web/src/payroll/svc.rs:734`

### `requests` — 1 chỗ

- `platform-rust/crates/platform-web/src/requests/http_ext.rs:61`

### `timeoff` — 6 chỗ

- `platform-rust/crates/platform-web/src/timeoff/plan.rs:119`
- `platform-rust/crates/platform-web/src/timeoff/req.rs:188`
- `platform-rust/crates/platform-web/src/timeoff/req.rs:224`
- `platform-rust/crates/platform-web/src/timeoff/tpl.rs:93`
- `platform-rust/crates/platform-web/src/timeoff/tpl.rs:164`
- `platform-rust/crates/platform-web/src/timeoff/tpl.rs:165`

### `workflow` — 4 chỗ

- `platform-rust/crates/platform-web/src/workflow/extras.rs:1064`
- `platform-rust/crates/platform-web/src/workflow/extras.rs:1065`
- `platform-rust/crates/platform-web/src/workflow/extras.rs:1241`
- `platform-rust/crates/platform-web/src/workflow/extras.rs:1242`

## Cách vá

Hạ tầng đã có sau khi gộp tuyến nhân khuôn: `platform-core/src/cau_hinh.rs` cho thứ tự ba tầng
**giá trị riêng của phân hệ → `org.*` → mặc định**. Phần lớn việc là máy móc: thay chuỗi đóng cứng
bằng một lần tra cấu hình.

⚠️ **Đừng làm cả 36 tệp trong một tuyến.** Nó đụng gần như mọi phân hệ nên sẽ xung đột với mọi tuyến
khác đang chạy. Chia theo bảng trên, mỗi tuyến một nhóm, chỉ phát khi nhóm đó không có tuyến nào mở.

⚠️ **Mỗi chỗ vá phải có phép thử**, và **giá trị mặc định phải giữ nguyên hành vi hiện tại**: trên CSDL
chưa đặt `org.*`, văn bản phải ra y hệt như trước khi vá.

## Cách đếm lại

Đếm bằng tay sẽ sai. Bỏ `#[cfg(test)]` và dòng chú thích ra, như tập lệnh đã dùng để sinh tài liệu này
(xem thông điệp commit của lần sửa 30/12 để lấy nguyên văn).