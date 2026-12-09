# Đặc tả thiết kế: Đánh giá KPI (QĐ 09) & Bảng điều hành (Lark Dashboard / BI)

> **Phân hệ:** `kpi` + `dashboard` (Chấm điểm xếp loại & Bảng điều hành tổng hợp) · **Đích triển khai:** `platform-rust`  
> **Trạng thái đối chiếu:** Kế thừa đầy đủ nghiệp vụ khu vực công trong `07-RA-SOAT-DOI-CHIEU-BASE.md` & `08-DOI-CHIEU-CHUC-NANG-CHI-TIET.md` (chấm điểm tháng/quý theo QĐ 09/QĐ-BQLDA-HCTH, bộ tiêu chí Mẫu 1A/1B, gợi ý tự động từ `tasks`/`meetings`, sổ vi phạm & điểm trừ, so sánh KPI giữa các kỳ, xếp loại năm, ma trận 9 ô, bảng điều hành tùy chỉnh theo phạm vi Ban/Phòng).  
> **Ranh giới bảo mật:** Bảng điều hành tổng hợp chỉ hiển thị số liệu thống kê theo Ban/Phòng (không lộ lương hay dữ liệu nhạy cảm công dân); Trưởng phòng chỉ xem dữ liệu phòng mình (`managedDeptIds`), chỉ Ban Giám đốc/HCTH được phân quyền mới xem toàn Ban.

---

## 1. Bối cảnh & Mục tiêu nâng cấp

CloneBase đã sở hữu lõi nghiệp vụ đánh giá rất sát quy chế nhà nước (QĐ 09): tự chấm điểm theo tỷ lệ hoàn thành công việc & mức độ đúng hạn từ `tasks`, cộng điểm trừ từ sổ vi phạm kỷ luật/điểm danh họp, Trưởng phòng nhận xét, HCTH tổng hợp và Giám đốc phê duyệt xếp loại.

Theo cảm hứng **Lark Dashboard (BI) + Performance**, bản Rust nâng cấp trải nghiệm theo 4 điểm:
1. **Bảng điều hành Lãnh đạo tùy biến (Customizable Executive Dashboard):** Khối thẻ chỉ số thời gian thực (tỷ lệ công việc đúng hạn, tỷ lệ duyệt đề xuất đúng SLA, tổng giải ngân vốn theo Bảng dữ liệu, tiến độ OKR quý) + bộ lọc theo Kỳ và Phòng ban.
2. **Phiếu chấm KPI liên thông minh bạch (Evidence-linked Review):** Trên từng tiêu chí Mẫu 1A/1B, hiển thị ngay con số gợi ý tự động (ví dụ: *18/20 việc đúng hạn = 90%*) kèm nút mở danh sách bằng chứng (`tasks`, `meetings` điểm danh) để người tự chấm và Trưởng phòng đối chiếu nhanh.
3. **So sánh đa kỳ & Ma trận 9 ô (Multi-period Trend & 9-Box Grid):** Theo dõi xu hướng xếp loại A/B/C/D qua 4 quý liên tiếp và bảng phân bổ ma trận 9 ô (Hiệu quả công việc × Năng lực/Kỷ luật) phục vụ công tác thi đua khen thưởng năm.
4. **Quy trình duyệt chốt bảng điểm rõ ràng:** Tự chấm → Trưởng phòng chấm & nhận xét → HCTH rà soát sổ vi phạm → Giám đốc phê duyệt khóa kỳ.

---

## 2. Điểm "Cảm hứng Lark" (Lark BI & Performance)

| Cơ chế Lark | Áp dụng cho Ban QLDA (`CloneBase`) |
|---|---|
| **Widget-based BI Dashboard** | Bố cục lưới thẻ chỉ số + biểu đồ thanh ngang/xu hướng sạch kiểu Swiss (chỉ dùng SVG nhẹ & CSS bar, không thư viện nặng), hỗ trợ ghim bộ lọc `Kỳ / Phòng ban`. |
| **Data-backed KPI Scoring** | Nút *"Tính gợi ý từ dữ liệu tháng"* kéo tỷ lệ hoàn thành từ `tasks` và số lần muộn/vắng từ `meetings`/`attendance` (chỉ đọc số tổng hợp, giải trình minh bạch). |
| **Calibration & 9-Box Matrix** | Góc nhìn cân đối xếp loại toàn Ban cho HCTH & Ban Giám đốc (ẩn khỏi nhân viên thường): ma trận 3×3 kết hợp Điểm kết quả công việc và Mức độ tuân thủ/năng lực. |
| **Period Comparison Strip** | Thanh so sánh trực tiếp điểm tháng này với tháng trước (`+3.5 điểm`) và trung bình phòng. |

---

## 3. Luồng nghiệp vụ chi tiết

```mermaid
flowchart TD
    AUTO["1. Tổng hợp dữ liệu nguồn (Tasks + Meetings + Chấp hành giờ)"] --> SELF["2. Viên chức tự chấm (Mẫu 1A/1B)"]
    SELF --> MGR["3. Trưởng phòng nhận xét & chấm cấp 1"]
    MGR --> HCTH["4. HCTH đối chiếu sổ vi phạm & tổng hợp toàn Ban"]
    HCTH --> DIR["5. Giám đốc phê duyệt & Khóa kỳ xếp loại"]
    DIR --> DASH["6. Đẩy số liệu ẩn danh hóa lên Bảng điều hành Dashboard"]
```

---

## 4. Trường dữ liệu đề xuất

> Kế thừa bảng Node (`kpi_cycles`, `kpi_evaluations`, `kpi_violations`, `dashboard_widgets`, …). Phần mở rộng Lark Dashboard & 9-box dùng tiền tố `rs_`:

### 4.1. Bố cục Bảng điều hành tùy biến (`rs_dashboard_layouts`)

| Cột | Kiểu (SQLite / PG) | Ràng buộc | Mô tả |
|---|---|---|---|
| `id` | `INTEGER` / `BIGINT` | `PK AUTOINCREMENT` | ID bố cục |
| `owner_id` | `INTEGER` / `BIGINT` | `NOT NULL` | Người tạo bố cục (hoặc `0` nếu là bố cục chuẩn toàn Ban) |
| `name` | `TEXT` | `NOT NULL` | Tên bảng điều hành (vd: "Giao ban Ban Giám đốc") |
| `scope_kind` | `TEXT` | `NOT NULL DEFAULT 'personal'` | `personal` \| `dept` \| `org` |
| `widgets_json` | `TEXT` / `JSONB` | `NOT NULL` | Danh sách widget (`kpi_summary`, `sla_rate`, `task_velocity`, `okr_health`, `table_chart`), kích thước & nguồn lọc |
| `updated_at` | `TEXT` / `TIMESTAMPTZ` | `NOT NULL` | Thời điểm cập nhật |

### 4.2. Chỉ số bằng chứng & Ma trận 9 ô (`rs_kpi_calibration`)

| Cột | Kiểu (SQLite / PG) | Ràng buộc | Mô tả |
|---|---|---|---|
| `evaluation_id` | `INTEGER` / `BIGINT` | `PK` | Tham chiếu `kpi_evaluations.id` |
| `evidence_snapshot_json` | `TEXT` / `JSONB` | `NOT NULL` | Ảnh chụp số lượng việc đúng hạn, trễ hạn, lượt họp tại thời điểm chốt kỳ |
| `performance_band` | `TEXT` | `NULL` | `low` \| `mid` \| `high` (trục Kết quả) |
| `competency_band` | `TEXT` | `NULL` | `low` \| `mid` \| `high` (trục Năng lực/Kỷ luật) |
| `calibrated_grade` | `TEXT` | `NULL` | Hạng đề xuất sau rà soát (`A`, `B`, `C`, `D`) |

---

## 5. API đề xuất

| Method | Đường dẫn | Quyền kiểm tra | Mục đích |
|---|---|---|---|
| `GET` | `/api/dashboard/overview` | Đăng nhập (lọc cứng theo `managedDeptIds` nếu không có `dashboard.view_all`) | Trả dữ liệu tổng hợp từ các module non-PII theo bộ lọc `cycle` & `dept_id`. |
| `GET` / `PUT` | `/api/dashboard/layouts` | Đăng nhập (layout cá nhân); Quản trị/Lãnh đạo (layout `org`) | Đọc và lưu cấu hình các widget trên Bảng điều hành tùy chỉnh. |
| `GET` | `/api/kpi/cycles/:cid/trend` | Quyền xem KPI cá nhân / phòng / toàn Ban | Trả chuỗi điểm so sánh nhiều kỳ và phân bổ xếp loại (`A/B/C/D`). |
| `GET` | `/api/kpi/cycles/:cid/nine-box` | Chỉ HCTH tổng hợp KPI & Ban Giám đốc (`kpi.calibrate`) | Trả ma trận phân bổ 9 ô theo phạm vi quản lý. |
| `POST` | `/api/kpi/evaluations/:id/refresh-evidence` | Chủ phiếu khi còn trạng thái nháp | Lấy lại số liệu gợi ý mới nhất từ `tasks` và `meetings`. |

---

## 6. Ràng buộc bảo mật & Lưu ý triển khai Rust

1. **Query-scoping bắt buộc theo phòng ban:** Trưởng phòng khi gọi `/api/dashboard/overview` hoặc `/api/kpi/cycles/:cid/trend` chỉ nhận số liệu thuộc các `dept_id` trong `managedDeptIds`; chặn `403` nếu truyền `dept_id` phòng khác.
2. **Bảo vệ dữ liệu ma trận 9 ô:** Chỉ vai trò có quyền thẩm định KPI cấp Ban mới truy cập được `/nine-box`; viên chức chỉ xem được kết quả xếp loại của chính mình.
3. **Không kéo dữ liệu lương/PII vào Dashboard:** Mọi widget tổng hợp trên Dashboard chỉ thống kê từ `tasks`, `requests`, `meetings`, `goals`, `tables` (non-PII).
