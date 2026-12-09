# Đặc tả thiết kế: Tuyển dụng, Hội nhập & Đào tạo (Lark People / Hire / Learning)

> **Phân hệ:** `recruit` (Tuyển dụng viên chức) + `onboarding` (Hội nhập – Bàn giao nghỉ việc) + `training` (Đào tạo – Bồi dưỡng nội bộ) · **Đích triển khai:** `platform-rust`  
> **Trạng thái đối chiếu:** Kế thừa toàn bộ chức năng đợt 2–3 trong `07-RA-SOAT-DOI-CHIEU-BASE.md` & `08-DOI-CHIEU-CHUC-NANG-CHI-TIET.md` (kế hoạch, đợt tuyển dụng, hội đồng, các vòng chấm, phiếu chấm & xếp hạng; 2 mẫu hội nhập/nghỉ việc tự giao việc theo ngày làm việc; khóa học, bài kiểm tra, chứng nhận, xác nhận đọc quy chế).  
> **Ranh giới bảo mật:** Hồ sơ cá nhân chi tiết của ứng viên (CCCD, số điện thoại, địa chỉ, bằng cấp) thuộc vùng PII cao do AI chính xử lý mã hóa & phân quyền chặt tại `hrm`/`recruit` backend. Tài liệu & mockup này chỉ thiết kế luồng điều phối, khung chấm điểm hội đồng theo **mã ứng viên ẩn danh** (`UV-xxx`), checklist hội nhập và học tập nội bộ non-PII.

---

## 1. Bối cảnh & Mục tiêu nâng cấp

Ba phân hệ này tạo thành chuỗi vòng đời công tác liên thông trong Ban QLDA: **Tuyển dụng viên chức (`recruit`) → Hội nhập nhận việc (`onboarding`) → Đào tạo & Bồi dưỡng quy chế (`training`)** (và luồng ngược lại khi nghỉ việc/điều chuyển: **Bàn giao công việc `handover`**).

Theo cảm hứng **Lark Hire + Lark Learning + People Workflow**, bản Rust tối ưu hóa 3 trải nghiệm:
1. **Phòng tuyến chấm thi Hội đồng minh bạch (Recruit Pipeline & Blind Scoring):** Tổ chức theo từng đợt tuyển dụng và các vòng (Xét hồ sơ → Phỏng vấn/Thực hành → Hội đồng chấm); mỗi thành viên hội đồng chỉ thấy **mã số ứng viên & phiếu chấm của mình** trước khi khóa vòng để đảm bảo khách quan, sau đó hệ thống tự tính điểm bình quân & xếp hạng.
2. **Lộ trình Hội nhập / Bàn giao tự động theo ngày công (`Onboarding Checklist Timeline`):** Khi kích hoạt đợt hội nhập hoặc bàn giao nghỉ việc, tự động sinh chuỗi công việc sang `tasks` theo mốc ngày làm việc (`T+1`, `T+3`, `T+7`, `T+30`) và tự cập nhật % hoàn tất khi phòng ban liên quan đóng việc.
3. **Không gian Đào tạo & Bồi dưỡng tập trung (Training Hub):** Danh sách khóa bồi dưỡng bắt buộc (Pháp luật Đấu thầu, NĐ 30/2020, An toàn lao động) kèm tiến độ bài học, bài kiểm tra trắc nghiệm tự chấm, cấp chứng nhận nội bộ và thống kê tỷ lệ xác nhận quy chế theo phòng.

---

## 2. Điểm "Cảm hứng Lark"

| Phân hệ | Điểm cảm hứng Lark | Áp dụng cho Ban QLDA |
|---|---|---|
| **Recruit** | **Kanban Pipeline + Structured Scorecard** | Chia cột theo vòng tuyển dụng (*Nộp hồ sơ → Đủ điều kiện → Hội đồng chấm → Đề xuất trúng tuyển*); phiếu chấm theo bộ tiêu chí có trọng số, tự tổng hợp xếp hạng. |
| **Onboarding** | **Milestone-based Auto Task Checklist** | Nhóm đầu việc theo phòng phối hợp (*HCTH cấp tài khoản/thẻ, Tài sản cấp thiết bị, Trưởng phòng giao việc mẫu*) và mốc ngày làm việc (`calendar.addWorkingDays`). |
| **Training** | **Course Cards + Quiz + Certificate Badge** | Giao diện thẻ khóa học rõ ràng (Bắt buộc / Tự chọn, Hạn hoàn thành), làm bài kiểm tra trắc nghiệm trực tiếp và tải chứng nhận hoàn thành. |

---

## 3. Luồng nghiệp vụ chi tiết

```mermaid
flowchart LR
    REC["1. Đợt tuyển dụng -> Vòng chấm Hội đồng -> Xếp hạng"] -->|Chốt trúng tuyển & AI chính tạo hồ sơ HRM| ONB["2. Kích hoạt Hội nhập (Sinh Checklist Tasks T+1..T+30)"]
    ONB -->|Đồng bộ event task.done| TRN["3. Gán khóa Đào tạo & Xác nhận đọc Quy chế bắt buộc"]
    TRN -->|Đạt bài kiểm tra| CERT["4. Cấp Chứng nhận nội bộ & Ghi nhận hoàn tất hội nhập"]
```

---

## 4. Trường dữ liệu đề xuất

> Kế thừa các bảng Node (`recruit_campaigns`, `recruit_rounds`, `recruit_scores`, `onboarding_runs`, `training_courses`, `training_attempts`, …). Các bảng bổ sung trải nghiệm Lark đặt tiền tố `rs_`:

### 4.1. Phiếu chấm ẩn danh & Khóa vòng hội đồng (`rs_recruit_round_locks`)

| Cột | Kiểu (SQLite / PG) | Ràng buộc | Mô tả |
|---|---|---|---|
| `round_id` | `INTEGER` / `BIGINT` | `PK` | ID vòng tuyển dụng |
| `blind_scoring` | `INTEGER` / `BOOLEAN` | `NOT NULL DEFAULT 1` | Che tên thí sinh (chỉ hiện mã `UV-xxx`) và che điểm thành viên khác khi chưa khóa |
| `locked_at` | `TEXT` / `TIMESTAMPTZ` | `NULL` | Thời điểm Chủ tịch hội đồng chốt điểm vòng |
| `locked_by` | `INTEGER` / `BIGINT` | `NULL` | Người chốt vòng |

### 4.2. Chứng nhận đào tạo & Xác nhận quy chế (`rs_training_certificates`)

| Cột | Kiểu (SQLite / PG) | Ràng buộc | Mô tả |
|---|---|---|---|
| `id` | `INTEGER` / `BIGINT` | `PK AUTOINCREMENT` | ID chứng nhận |
| `course_id` | `INTEGER` / `BIGINT` | `NOT NULL` | ID khóa học |
| `user_id` | `INTEGER` / `BIGINT` | `NOT NULL` | Viên chức hoàn thành |
| `score_pct` | `INTEGER` | `NOT NULL` | Điểm bài kiểm tra (%) |
| `cert_code` | `TEXT` | `NOT NULL UNIQUE` | Mã chứng nhận nội bộ (`DT-2026-...`) |
| `issued_at` | `TEXT` / `TIMESTAMPTZ` | `NOT NULL` | Ngày cấp |

---

## 5. API đề xuất

| Method | Đường dẫn | Quyền kiểm tra | Mục đích |
|---|---|---|---|
| `GET` | `/api/recruit/campaigns/:cid/pipeline` | Thành viên hội đồng / CBNS | Trả số lượng & danh sách mã ứng viên theo từng vòng (ẩn PII chi tiết với người không có quyền CBNS). |
| `POST` | `/api/recruit/rounds/:rid/score` | Thành viên hội đồng được phân công vòng `rid` | Gửi phiếu chấm điểm theo từng tiêu chí của vòng (chặn sửa sau khi `locked_at` khác NULL). |
| `POST` | `/api/recruit/rounds/:rid/lock` | Chủ tịch / Thư ký hội đồng | Khóa điểm vòng và công bố bảng xếp hạng tổng hợp. |
| `GET` / `POST` | `/api/onboarding/runs` | CBNS / Quản lý phòng liên quan (chỉ xem đợt thuộc phạm vi) | Khởi tạo và theo dõi tiến độ lộ trình hội nhập / bàn giao nghỉ việc theo mốc ngày làm việc. |
| `GET` | `/api/training/my-courses` | Đăng nhập | Lấy danh sách khóa học bắt buộc/tự chọn, trạng thái bài kiểm tra và chứng nhận của cá nhân. |
| `POST` | `/api/training/courses/:id/submit-quiz` | Học viên khóa học | Nộp bài trắc nghiệm, tự chấm điểm ở backend và cấp `rs_training_certificates` nếu đạt ngưỡng. |

---

## 6. Ràng buộc bảo mật & Lưu ý triển khai Rust

1. **Cô lập PII ứng viên (`recruit`):** Thành viên hội đồng chấm điểm chỉ nhận được mã ứng viên, vị trí dự tuyển và phần nội dung chuyên môn được phép chấm — không tự động trả số CCCD, địa chỉ hay số điện thoại cá nhân.
2. **Đóng gói chuyển sang `hrm` ở backend lõi:** Thao tác "Chuyển ứng viên trúng tuyển thành hồ sơ nhân sự" gọi qua hàm nội bộ do AI chính cài đặt trong `hrmService`, không đi qua giao diện public.
3. **Bàn giao khi nghỉ việc (`handover`):** Mọi đầu việc, đề xuất đang mở được quét qua hợp đồng `Module::handover` và ghi nhật ký kiểm toán đầy đủ trước khi vô hiệu hóa tài khoản.
