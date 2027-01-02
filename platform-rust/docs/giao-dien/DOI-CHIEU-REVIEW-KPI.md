# Đối chiếu Đánh giá (Base Review) ↔ CloneBase `kpi`

> **Nguồn:** 19 bài hướng dẫn Base Review (skill `base-assistant`,
> `references/modules/base-review.md`) + mã CloneBase (`0022_kpi.sql`, `kpi.rs`, `kpi_data.json`,
> `kpi/{annual,quarter,products,evidence,util,overview}.rs`).
>
> **Đây là phân hệ quan trọng nhất cho câu hỏi "cái bàn đa năng" của HCTH** — vì nó là phân hệ
> **gắn chặt nhất vào một tổ chức cụ thể** trong cả kho.

---

## 1. Base Review có gì — lại là một cái khuôn, không giấu giếm

19 bài, và **13 trong số đó là bài "tạo/xoá" một thành phần của khuôn**:

| Thành phần khuôn | Bài |
|---|---|
| **Model** (mô hình năng lực) | *"Tạo Model"* |
| **Chỉ số** (index) + **nhóm index** | *"Cách tạo chỉ số"*, *"Cách tạo nhóm index"*, *"Xoá chỉ số đánh giá"* |
| **Chủ đề đánh giá** | *"Cách tạo chủ đề đánh giá"* |
| **Mẫu đánh giá** + **trường tùy chỉnh trong mẫu** | *"Tạo mẫu đánh giá"*, *"Thêm trường tùy chỉnh vào mẫu đánh giá"* |
| **Chính sách đánh giá** | *"Tạo chính sách đánh giá"*, *"Xoá chính sách đánh giá"* |
| **Chu kỳ** + thời hạn từng loại đánh giá trong chu kỳ | *"Tạo chu kỳ đánh giá"*, *"Chỉnh sửa thời hạn từng loại đánh giá thuộc chu kỳ"*, *"Cách xóa 1 chu kỳ"* |
| **Khảo sát** + nhóm khảo sát | *"Cách tạo surveys"*, *"Tạo nhóm cho survey"* |
| **Đồ thị** | *"Cách tạo Graph (Đồ thị)"* |

Phần còn lại: phản hồi cho nhân sự, xuất Excel kết quả, xoá hồ sơ đánh giá, các con số giới hạn.

**Base không đổ sẵn một bộ tiêu chí nào.** Khách tự dựng chỉ số, mẫu, chính sách, chu kỳ — đúng
khuôn mẫu đã thấy ở Workflow, Office, HRM, Payroll, Wework.

---

## 2. CloneBase `kpi` có gì

**13 bảng** ([0022_kpi.sql](../../crates/platform-core/migrations/0022_kpi.sql)):
`kpi_periods` · `kpi_evaluations` · `kpi_eval_history` · `kpi_violations` · `kpi_peer_reviews` ·
`kpi_appeals` · `kpi_quarter_results` · `kpi_annual` · `kpi_annual_history` · `kpi_potential` ·
`kpi_prod_catalog` · `kpi_prod_sheets` · `kpi_prod_items`.

Và một tệp dữ liệu: [`kpi_data.json`](../../crates/platform-web/src/kpi_data.json) (38 KB).

---

## 3. ⚠️ CÂU HỎI QUAN TRỌNG NHẤT: khuôn hay cột cứng? — Tôi suýt sai CẢ HAI HƯỚNG

Đọc `kpi.rs:145` thấy **`static RAW: &str = include_str!("kpi_data.json")`** — nạp lúc **biên dịch**,
phiên bản `QD09-2026-v1`. Tôi định viết: *"đây là phân hệ đổ cứng hoàn toàn, không bán cho cơ quan
khác được"*.

Đọc tiếp thì thấy **có đường ghi đè lúc chạy**: `kpi/annual.rs:125` đọc `settings` khoá
`kpi.ext_config`, `:203` ghi, và `config()` làm **`deep_merge(default_config(), over)`** — có
kiểm tra nghiệp vụ thật (`save_config` bắt *"Ngưỡng phải giảm dần: HTXSNV > HTTNV > HTNV"*).
Nếu dừng ở đây tôi lại viết ngược: *"cấu hình được hết"*. **Cũng sai.**

Sự thật nằm chính giữa, và phải đọc cả hai nơi mới thấy:

| Phần | Nơi | Sửa lúc chạy? |
|---|---|---|
| **Ngưỡng xếp loại** `HTXS`/`HTT`/`HT`, `basis`, `noHtxsIfQuarterKht`, `disciplineKht`, `htxsCapPercent`, `capBase` | `default_config()` + `kpi.ext_config` | ✅ **Được** |
| **Ma trận** `perfHigh` / `perfMid` | nt | ✅ **Được** |
| **Chấm theo sản phẩm**: trọng số tiến độ/kết quả, bậc trừ theo trễ, `kpiMax`, `generalMax`, `bonusPerItemPct`, `bonusCapPct`, `exceedMinPct`, `lateMaxPctForHT`, `defaultStdPoints`, `defaultDifficulty` | nt | ✅ **Được** |
| **Bộ tiêu chí** — `catalog` 50 mục | `kpi_data.json`, `include_str!` | ✅ **Được** — *vá 02/01/2027:* cơ quan nạp quy chế riêng qua `PUT /api/kpi/quy-che` (tệp `<DATA_DIR>/kpi-quy-che.json`), có hiệu lực sau khi khởi động lại tiến trình của cơ quan. |
| **Bộ biểu mẫu** — `1A_LD`, `1A_CM`, `1B_LX`, `1B_BV`, `1B_TV`, `1B_KHAC` | nt | ✅ **Được** — *vá 02/01/2027:* cơ quan nạp quy chế riêng qua `PUT /api/kpi/quy-che` (tệp `<DATA_DIR>/kpi-quy-che.json`), có hiệu lực sau khi khởi động lại tiến trình của cơ quan. |
| **Nhóm chức danh** I / II / III | nt | ✅ **Được** — *vá 02/01/2027:* cơ quan nạp quy chế riêng qua `PUT /api/kpi/quy-che` (tệp `<DATA_DIR>/kpi-quy-che.json`), có hiệu lực sau khi khởi động lại tiến trình của cơ quan. |
| **Mã xếp loại** `KHT` / `HT` / `HTT` / `HTXS` | nt | ✅ **Được** — *vá 02/01/2027:* cơ quan nạp quy chế riêng qua `PUT /api/kpi/quy-che` (tệp `<DATA_DIR>/kpi-quy-che.json`), có hiệu lực sau khi khởi động lại tiến trình của cơ quan. |
| **8 luật**: `extraDeductionCapPerMonth`, `demoteLate30Times`, `demoteUnpaidDays`, `demoteFlagAbsences`, `earlyRateThreshold`, `meetingLateMinutes`, `appealWorkingDays`, `extraGroups` | nt | ✅ **Được** — *vá 02/01/2027:* `rules` nằm trong cùng tệp quy chế, nạp qua `PUT /api/kpi/quy-che`. |

**Nói gọn (đã lỗi thời từ 02/01/2027): các NÚM VẶN chỉnh được, BỘ TIÊU CHÍ và BỘ BIỂU MẪU nay cũng
nạp được.** Cơ quan khác nạp quy chế của mình bằng một tệp JSON ở màn hình *KPI → Quy chế*, hoặc
`PUT /api/kpi/quy-che`. Tệp được kiểm ngay lúc nạp bằng CHÍNH kiểu dữ liệu mà hệ thống đọc (thiếu
phần nào, hay thứ tự xếp loại nhắc mã lạ, là từ chối tại chỗ) — để cơ quan không mất một lần khởi
động mới biết tệp hỏng. Nạp hỏng thì quy chế đang chạy vẫn nguyên.

Vì sao phải khởi động lại mới có hiệu lực, chứ không đổi nóng: bộ tiêu chí được đọc ở 22 chỗ trong
mã dưới dạng `&'static`, và quan trọng hơn — đổi thang điểm giữa lúc có phiếu đang chấm dở thì số
chấm trước và sau không còn so được với nhau. Mỗi cơ quan chạy một tiến trình riêng nên khởi động
lại là việc của riêng cơ quan đó.

### Nghĩa là gì cho mục tiêu bán cho cơ quan khác

- **Mã xếp loại `KHT`/`HT`/`HTT`/`HTXS` đổ cứng là ĐÚNG** — đó là thang xếp loại chung của cả nền
  công vụ, không cơ quan nào tự đặt khác. Giữ nguyên.
- **Bộ tiêu chí 50 mục và 6 biểu mẫu 1A/1B là của riêng Quyết định 09/2026 của Ban này.** Cơ quan
  khác có quy chế khác, biểu mẫu khác. Đây **chính là chỗ chặn** việc bán ra ngoài — không phải vì
  thiếu tính năng, mà vì **quy chế của một đơn vị đang được biên dịch vào tệp nhị phân**.
- **Nhưng khoảng cách ngắn hơn vẻ ngoài**: dữ liệu đã **tách sẵn thành JSON có đánh phiên bản**
  (`current_version: "QD09-2026-v1"`). Bước từ "biên dịch vào" sang "mỗi cơ quan một bộ" là **đổi
  nguồn nạp**: thay `include_str!` bằng đọc từ CSDL/`settings` theo đơn vị, giữ tệp JSON hiện tại
  làm bộ mặc định. Không phải viết lại phân hệ.

---

## 4. KHÁC BIỆT THẬT

### Base có, CloneBase không có

| # | Thiếu | Base (bằng chứng) | CloneBase |
|---|---|---|---|
| 1 | **Tự dựng chỉ số và nhóm chỉ số** | *"Cách tạo chỉ số"*, *"Cách tạo nhóm index"* | `catalog` 50 mục cố định trong `kpi_data.json` |
| 2 | **Tự dựng mẫu đánh giá + trường tùy chỉnh trong mẫu** | *"Tạo mẫu đánh giá"*, *"Thêm trường tùy chỉnh vào mẫu đánh giá"* | 6 biểu mẫu cố định |
| 3 | **Chính sách đánh giá** như một thực thể tạo/xoá được | *"Tạo chính sách đánh giá"*, *"Xoá chính sách đánh giá"* | Luật nằm trong `rules` (8 khoá) + `kpi.ext_config` |
| 4 | **Khảo sát (survey) + nhóm khảo sát** | *"Cách tạo surveys"*, *"Tạo nhóm cho survey"* | Không có |
| 5 | **Mô hình năng lực (Model)** | *"Tạo Model"* | Có `kpi_potential` nhưng không phải mô hình dựng được |
| 6 | **Đồ thị tự tạo** | *"Cách tạo Graph (Đồ thị)"* | Có `kpi/overview.rs` nhưng biểu đồ định sẵn |
| 7 | **Thời hạn riêng cho từng loại đánh giá trong chu kỳ** | *"Chỉnh sửa thời hạn từng loại đánh giá thuộc chu kỳ"* | `kpi_periods` một hạn/kỳ |
| 8 | **Xuất Excel kết quả** | *"Xuất excel kết quả đánh giá trong performance model"* | Chưa thấy route xuất trong `kpi` |

### CloneBase có, Base (theo 19 bài) KHÔNG có

| # | Chức năng | Bằng chứng |
|---|---|---|
| A | **Khiếu nại kết quả đánh giá**, có hạn khiếu nại tính theo ngày làm việc | `kpi_appeals` + luật `appealWorkingDays` |
| B | **Vi phạm trừ điểm** có danh mục hành vi | `kpi_violations` + `catalog`; `core_comments` `NATIVE` có `kpi_violation` |
| C | **Tụt hạng tự động theo hành vi**: đi muộn 30 lần, nghỉ không lương, nghỉ bị gắn cờ | `rules.demoteLate30Times`, `demoteUnpaidDays`, `demoteFlagAbsences` |
| D | **Trần trừ điểm mỗi tháng** | `rules.extraDeductionCapPerMonth` |
| E | **Chấm theo sản phẩm đầu ra** — danh mục, phiếu, từng mục, có độ khó và điểm chuẩn | `kpi_prod_catalog`, `kpi_prod_sheets`, `kpi_prod_items`, `defaultDifficulty`, `defaultStdPoints` |
| F | **Trần tỷ lệ HTXS** — khống chế số người đạt xuất sắc | `htxsCapPercent`, `capBase` |
| G | **Chặn HTXS nếu có quý KHT** | `noHtxsIfQuarterKht` |
| H | **Kỷ luật thì xếp KHT** | `disciplineKht` |
| I | **Lịch sử đánh giá quý và năm tách riêng** | `kpi_eval_history`, `kpi_annual_history` |
| J | **Đánh giá chéo đồng cấp** | `kpi_peer_reviews` |
| K | **Minh chứng kèm theo** | `kpi/evidence.rs` |
| L | **Phiên bản quy chế ghi trong dữ liệu** | `current_version: "QD09-2026-v1"` |

---

## 5. Hai triết lý

- **Base**: bán **khuôn đánh giá năng lực**. Khách tự dựng chỉ số, mẫu, chính sách, chu kỳ, khảo
  sát, đồ thị. Hệ quy chiếu là doanh nghiệp — mỗi công ty một bộ tiêu chí, Base không dám đổ cứng.
- **CloneBase**: đổ sẵn **đúng Quyết định 09/2026** của Ban, kèm những thứ chỉ nền công vụ mới có:
  khiếu nại có hạn theo ngày làm việc, trần tỷ lệ xuất sắc, tụt hạng theo hành vi chuyên cần, chặn
  xuất sắc nếu có quý không hoàn thành, kỷ luật thì không hoàn thành.

Base **không thể** làm những thứ ở cột CloneBase bằng cách cấu hình — chúng không phải tham số, mà
là **luật**. Ngược lại CloneBase không cho người dùng tự thêm chỉ số.

---

## 6. Việc tiếp (ghi nhận, chưa làm)

- [ ] **Chuyển `kpi_data.json` từ `include_str!` sang nạp theo đơn vị** — đây là **việc then chốt
      cho mục tiêu đa đơn vị**, và rẻ hơn vẻ ngoài vì dữ liệu đã tách sẵn và đã có `current_version`.
      Giữ tệp hiện tại làm bộ mặc định.
- [ ] **Xuất Excel kết quả đánh giá** — Base có, ta chưa; hạ tầng `assets_xlsx.rs` đã có sẵn
      (xem [RA-LAI-DANH-SACH-TA-THIEU.md](RA-LAI-DANH-SACH-TA-THIEU.md) mục 2.2: việc là *nối*,
      không phải *dựng*).
- [ ] **Thời hạn riêng từng loại đánh giá trong chu kỳ** — một cột.
- [ ] Cân nhắc **khảo sát (survey)** — Base có, ta không; chưa rõ cơ quan có cần.
