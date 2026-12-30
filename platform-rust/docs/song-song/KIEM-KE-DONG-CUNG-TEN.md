# Kiểm kê 86 chỗ còn đóng cứng tên cơ quan

Đo ngày 30/12/2026 trên `main`: **86 chỗ** trong **43 tệp mã sản phẩm**
(không tính mã kiểm thử — đóng cứng trong phép thử là bình thường).

Tìm bằng: `Bình Quới`, `Ban Giám đốc`, `UBND phường`, `"HCTH"`.

> **Đây là chặn thật của định hướng "cái bàn bán được cho cơ quan khác".** Mỗi chỗ ở đây là một chỗ
> cơ quan thứ hai sẽ thấy tên của Ban QLDA ĐTXD phường Bình Quới trên văn bản của chính họ.

## Chia việc theo phân hệ (để các tuyến không giẫm chân nhau)

| Phân hệ | Số chỗ | Số tệp |
|---|---:|---:|
| `docs` | 11 | 7 |
| `kpi` | 11 | 3 |
| `esign` | 11 | 3 |
| `meetings` | 9 | 4 |
| `timeoff` | 7 | 4 |
| `citizen` | 6 | 3 |
| `account` | 5 | 1 |
| `gpmb` | 5 | 3 |
| `workflow` | 4 | 1 |
| `training` | 3 | 2 |
| `payroll` | 3 | 2 |
| `recruit` | 2 | 2 |
| `attendance` | 2 | 1 |
| `cau_hinh` | 1 | 1 |
| `assets_http` | 1 | 1 |
| `automation` | 1 | 1 |
| `tables_http` | 1 | 1 |
| `ipm` | 1 | 1 |
| `news` | 1 | 1 |
| `requests` | 1 | 1 |

## Chi tiết

### `cau_hinh` — 1 chỗ

- `platform-rust/crates/platform-core/src/cau_hinh.rs:9`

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

### `docs` — 11 chỗ

- `platform-rust/crates/platform-web/src/docs.rs:380`
- `platform-rust/crates/platform-web/src/docs/archive.rs:976`
- `platform-rust/crates/platform-web/src/docs/archive.rs:987`
- `platform-rust/crates/platform-web/src/docs/archive.rs:1004`
- `platform-rust/crates/platform-web/src/docs/import.rs:142`
- `platform-rust/crates/platform-web/src/docs/meta.rs:41`
- `platform-rust/crates/platform-web/src/docs/print.rs:175`
- `platform-rust/crates/platform-web/src/docs/print.rs:176`
- `platform-rust/crates/platform-web/src/docs/reports.rs:355`
- `platform-rust/crates/platform-web/src/docs/send.rs:289`
- `platform-rust/crates/platform-web/src/docs/send.rs:290`

### `gpmb` — 5 chỗ

- `platform-rust/crates/platform-web/src/gpmb.rs:389`
- `platform-rust/crates/platform-web/src/gpmb/cases.rs:1769`
- `platform-rust/crates/platform-web/src/gpmb/config.rs:28`
- `platform-rust/crates/platform-web/src/gpmb/config.rs:53`
- `platform-rust/crates/platform-web/src/gpmb/config.rs:89`

### `kpi` — 11 chỗ

- `platform-rust/crates/platform-web/src/kpi.rs:41`
- `platform-rust/crates/platform-web/src/kpi.rs:855`
- `platform-rust/crates/platform-web/src/kpi.rs:1359`
- `platform-rust/crates/platform-web/src/kpi.rs:1415`
- `platform-rust/crates/platform-web/src/kpi.rs:1421`
- `platform-rust/crates/platform-web/src/kpi/annual.rs:602`
- `platform-rust/crates/platform-web/src/kpi/annual.rs:623`
- `platform-rust/crates/platform-web/src/kpi/annual.rs:978`
- `platform-rust/crates/platform-web/src/kpi/quarter.rs:211`
- `platform-rust/crates/platform-web/src/kpi/quarter.rs:731`
- `platform-rust/crates/platform-web/src/kpi/quarter.rs:785`

### `meetings` — 9 chỗ

- `platform-rust/crates/platform-web/src/meetings.rs:47`
- `platform-rust/crates/platform-web/src/meetings/extra.rs:572`
- `platform-rust/crates/platform-web/src/meetings/extra.rs:583`
- `platform-rust/crates/platform-web/src/meetings/extra.rs:584`
- `platform-rust/crates/platform-web/src/meetings/extra.rs:638`
- `platform-rust/crates/platform-web/src/meetings/extra.rs:668`
- `platform-rust/crates/platform-web/src/meetings/series.rs:13`
- `platform-rust/crates/platform-web/src/meetings/series_api.rs:1709`
- `platform-rust/crates/platform-web/src/meetings/series_api.rs:1710`

### `recruit` — 2 chỗ

- `platform-rust/crates/platform-web/src/recruit.rs:833`
- `platform-rust/crates/platform-web/src/recruit/campaign.rs:761`

### `tables_http` — 1 chỗ

- `platform-rust/crates/platform-web/src/tables_http.rs:1706`

### `timeoff` — 7 chỗ

- `platform-rust/crates/platform-web/src/timeoff.rs:79`
- `platform-rust/crates/platform-web/src/timeoff/plan.rs:119`
- `platform-rust/crates/platform-web/src/timeoff/req.rs:188`
- `platform-rust/crates/platform-web/src/timeoff/req.rs:224`
- `platform-rust/crates/platform-web/src/timeoff/tpl.rs:93`
- `platform-rust/crates/platform-web/src/timeoff/tpl.rs:164`
- `platform-rust/crates/platform-web/src/timeoff/tpl.rs:165`

### `training` — 3 chỗ

- `platform-rust/crates/platform-web/src/training.rs:68`
- `platform-rust/crates/platform-web/src/training.rs:195`
- `platform-rust/crates/platform-web/src/training/http.rs:1469`

### `attendance` — 2 chỗ

- `platform-rust/crates/platform-web/src/attendance/r_ext.rs:1063`
- `platform-rust/crates/platform-web/src/attendance/r_ext.rs:1064`

### `citizen` — 6 chỗ

- `platform-rust/crates/platform-web/src/citizen/consts.rs:159`
- `platform-rust/crates/platform-web/src/citizen/public.rs:67`
- `platform-rust/crates/platform-web/src/citizen/public.rs:69`
- `platform-rust/crates/platform-web/src/citizen/public.rs:259`
- `platform-rust/crates/platform-web/src/citizen/tpl.rs:169`
- `platform-rust/crates/platform-web/src/citizen/tpl.rs:251`

### `esign` — 11 chỗ

- `platform-rust/crates/platform-web/src/esign/ext.rs:326`
- `platform-rust/crates/platform-web/src/esign/ext.rs:718`
- `platform-rust/crates/platform-web/src/esign/ext.rs:719`
- `platform-rust/crates/platform-web/src/esign/ext.rs:764`
- `platform-rust/crates/platform-web/src/esign/ext.rs:765`
- `platform-rust/crates/platform-web/src/esign/pdf.rs:1024`
- `platform-rust/crates/platform-web/src/esign/pdf.rs:1025`
- `platform-rust/crates/platform-web/src/esign/pdf.rs:1059`
- `platform-rust/crates/platform-web/src/esign/pdf.rs:1072`
- `platform-rust/crates/platform-web/src/esign/pdf.rs:1073`
- `platform-rust/crates/platform-web/src/esign/pdf/cert.rs:12`

### `ipm` — 1 chỗ

- `platform-rust/crates/platform-web/src/ipm/projects.rs:151`

### `news` — 1 chỗ

- `platform-rust/crates/platform-web/src/news/posts.rs:1089`

### `payroll` — 3 chỗ

- `platform-rust/crates/platform-web/src/payroll/cfg.rs:27`
- `platform-rust/crates/platform-web/src/payroll/svc.rs:733`
- `platform-rust/crates/platform-web/src/payroll/svc.rs:734`

### `requests` — 1 chỗ

- `platform-rust/crates/platform-web/src/requests/http_ext.rs:61`

### `workflow` — 4 chỗ

- `platform-rust/crates/platform-web/src/workflow/extras.rs:1064`
- `platform-rust/crates/platform-web/src/workflow/extras.rs:1065`
- `platform-rust/crates/platform-web/src/workflow/extras.rs:1241`
- `platform-rust/crates/platform-web/src/workflow/extras.rs:1242`

## Cách vá

Hạ tầng đã có sau khi gộp tuyến nhân khuôn: `platform-core/src/cau_hinh.rs` cho thứ tự ba tầng
**giá trị riêng của phân hệ → `org.*` → mặc định**. Việc còn lại phần lớn là máy móc: thay chuỗi
đóng cứng bằng một lần tra cấu hình.

⚠️ **Đừng làm cả 43 tệp trong một tuyến.** Nó đụng gần như mọi phân hệ, nên sẽ xung đột với mọi
tuyến khác đang chạy. Chia theo bảng trên, mỗi tuyến một nhóm phân hệ, và chỉ phát khi nhóm đó
không có tuyến nào khác đang mở.

⚠️ **Mỗi chỗ vá phải có phép thử.** Không thì lần sau có người đóng cứng lại mà không ai biết.