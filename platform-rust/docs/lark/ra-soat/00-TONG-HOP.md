# Tổng hợp rà soát 24 bản vẽ cũ so với giao diện thật

> **Nhánh:** `docs/antigravity-dot4` · **Gói 4**
> **Phạm vi:** 24 phân hệ không chứa dữ liệu cá nhân (`platform-rust/mockups/<phân hệ>.html` so với `platform-rust/web/src/views/<phân hệ>/`).
> **Loại trừ tuyệt đối:** không mở, không rà `hrm`, `payroll`, `citizen`, `gpmb`, `ipm` (và các bản vẽ chung liên quan).
> **Nguyên tắc:** **chưa sửa bản vẽ** ở bước này — chỉ tổng hợp độ lệch để quyết định giữ, cập nhật, thay mới hoặc bỏ.

---

## 1. Thống kê nhanh

| Nhóm đánh giá | Số phân hệ | Danh sách |
|---|---:|---|
| **Khớp cao — Giữ** | **1** | `admin` (làm mới 28/12, 1.447 dòng, sạch CDN) |
| **Khá đầy đủ — Cập nhật nhẹ / đối chiếu bổ sung** | **4** | `meetings` (925 dòng), `chat` (842 dòng), `tables` (684 dòng), `automation` (600 dòng, đã có thêm 3 bản vẽ luồng mới) |
| **Lạc hậu vừa — Cập nhật vừa** | **3** | `booking` (185 dòng / 9 tệp), `delegation` (166 dòng / 3 tệp), `portal` (153 dòng / 5 tệp — lưu ý trùng với `portal-workplace.html`) |
| **Lạc hậu vừa–nặng — Cập nhật lớn** | **7** | `assets`, `docs` (36 tệp thật!), `goals`, `news`, `requests`, `tasks`, `workflow` (24 tệp thật!) |
| **Lạc hậu nặng — Thay mới hoặc bỏ (chỉ là khung 120 dòng)** | **9** | `attendance`, `dashboard`, `drive`, `esign`, `kpi`, `onboarding`, `recruit`, `timeoff`, `training` |
| **Tổng** | **24** | **23/24 bản vẽ cũ còn nạp Google Fonts ngoài (CDN)** |

---

## 2. Bảng chi tiết 24 phân hệ

| Phân hệ | Tệp rà soát | Dòng mockup | Cập nhật cuối | Tệp thật | CDN ngoài | Đánh giá | Đề nghị |
|---|---|---:|---|---:|---|---|---|
| Quản trị hệ thống | [admin.md](admin.md) | 1.447 | 2026-12-28 | 26 | Sạch | Khớp cao | Giữ (đã làm mới 28/12) |
| Quản lý Tài sản | [assets.md](assets.md) | 173 | 2026-12-09 | 20 | Có CDN | Lạc hậu vừa–nặng | Cập nhật lớn |
| Chấm công & Phân ca | [attendance.md](attendance.md) | 120 | 2026-12-09 | 11 | Có CDN | Lạc hậu nặng | Thay mới hoặc bỏ |
| Tự động hóa | [automation.md](automation.md) | 600 | 2026-12-09 | 14 | Có CDN | Khá đầy đủ | Cập nhật nhẹ (đã có 3 bản vẽ luồng mới) |
| Đặt phòng & xe | [booking.md](booking.md) | 185 | 2026-12-09 | 9 | Có CDN | Lạc hậu vừa | Cập nhật vừa |
| Tin nhắn nội bộ | [chat.md](chat.md) | 842 | 2026-12-09 | 25 | Có CDN | Khá đầy đủ | Cập nhật nhẹ |
| Bảng điều hành | [dashboard.md](dashboard.md) | 120 | 2026-12-09 | 14 | Có CDN | Lạc hậu nặng | Thay mới hoặc bỏ |
| Ủy quyền | [delegation.md](delegation.md) | 166 | 2026-12-09 | 3 | Có CDN | Lạc hậu vừa | Cập nhật vừa |
| Văn bản – Văn thư | [docs.md](docs.md) | 181 | 2026-12-09 | 36 | Có CDN | Lạc hậu vừa–nặng | Cập nhật lớn |
| Kho tệp & Tài liệu | [drive.md](drive.md) | 120 | 2026-12-09 | 14 | Có CDN | Lạc hậu nặng | Thay mới hoặc bỏ |
| Ký điện tử nội bộ | [esign.md](esign.md) | 120 | 2026-12-09 | 15 | Có CDN | Lạc hậu nặng | Thay mới hoặc bỏ |
| Mục tiêu OKR | [goals.md](goals.md) | 162 | 2026-12-10 | 11 | Có CDN | Lạc hậu vừa–nặng | Cập nhật lớn |
| Đánh giá KPI (QĐ 09) | [kpi.md](kpi.md) | 120 | 2026-12-09 | 25 | Có CDN | Lạc hậu nặng | Thay mới hoặc bỏ |
| Cuộc họp & Lịch công tác | [meetings.md](meetings.md) | 925 | 2026-12-09 | 19 | Có CDN | Khá đầy đủ | Cập nhật nhẹ |
| Bảng tin – Tri thức | [news.md](news.md) | 247 | 2026-12-09 | 10 | Có CDN | Lạc hậu vừa–nặng | Cập nhật lớn |
| Hội nhập – nghỉ việc | [onboarding.md](onboarding.md) | 120 | 2026-12-09 | 12 | Có CDN | Lạc hậu nặng | Thay mới hoặc bỏ |
| Cổng thông tin cá nhân | [portal.md](portal.md) | 153 | 2026-12-10 | 5 | Có CDN | Lạc hậu vừa | Cập nhật vừa (chốt với `portal-workplace.html`) |
| Tuyển dụng nhân sự | [recruit.md](recruit.md) | 120 | 2026-12-09 | 24 | Có CDN | Lạc hậu nặng | Thay mới hoặc bỏ |
| Đề xuất – Tờ trình | [requests.md](requests.md) | 198 | 2026-12-10 | 16 | Có CDN | Lạc hậu vừa–nặng | Cập nhật lớn |
| Bảng dữ liệu | [tables.md](tables.md) | 684 | 2026-12-09 | 19 | Có CDN | Khá đầy đủ | Cập nhật nhẹ |
| Công việc – Dự án | [tasks.md](tasks.md) | 221 | 2026-12-09 | 18 | Có CDN | Lạc hậu vừa–nặng | Cập nhật lớn |
| Nghỉ phép – Công tác | [timeoff.md](timeoff.md) | 120 | 2026-12-09 | 12 | Có CDN | Lạc hậu nặng | Thay mới hoặc bỏ |
| Đào tạo & Bồi dưỡng | [training.md](training.md) | 120 | 2026-12-09 | 20 | Có CDN | Lạc hậu nặng | Thay mới hoặc bỏ |
| Quy trình | [workflow.md](workflow.md) | 166 | 2026-12-09 | 24 | Có CDN | Lạc hậu vừa–nặng | Cập nhật lớn |

---

## 3. Ba phát hiện chung quan trọng

1. **9 bản vẽ 120 dòng gần như không còn giá trị đối chiếu** (`attendance`, `dashboard`, `drive`, `esign`, `kpi`, `onboarding`, `recruit`, `timeoff`, `training`) — vì giao diện thật đã hoàn thiện đầy đủ và vượt xa các khung tóm tắt ban đầu. Nên **chuyển vào lưu trữ hoặc bỏ**, chỉ dựng bản vẽ mới khi thiết kế tính năng mới (như đã làm với `automation-builder.html` và 10 màn di động ở Gói 2).
2. **23/24 bản vẽ cũ vẫn chứa `@import` Google Fonts ngoài** — trái tiêu chuẩn ngoại tuyến trong `platform-rust/DESIGN.md`. Bản vẽ nào giữ lại cần gỡ dòng này để mở được không cần Internet.
3. **Các bản vẽ trùng lặp nên dọn gọn khi quyết định:** `automation.html` (đã có 3 bản vẽ luồng mới), `portal.html` vs `portal-workplace.html`, và các cặp `docs-wiki.html`, `drive-esign.html`, `goals-okr.html`, `kpi-dashboard.html`, `requests-approval.html`, `timeoff-attendance.html`, `onboarding-training-recruit.html`.

---

## 4. Khuyến nghị thứ tự xử lý tiếp theo

1. **Dọn / lưu trữ trước** 9 khung 120 dòng để tránh gây nhầm lẫn khi bàn giao tài liệu thiết kế.
2. **Gỡ Google Fonts CDN** ở 5 bản vẽ còn giữ (`meetings`, `chat`, `tables`, `automation`, cùng các bản vẽ nào được chọn giữ tiếp).
3. **Không cần vẽ lại toàn bộ 24 bản vẽ desktop** vì giao diện thật (`/ui/`) và 25 sổ tay (`docs/so-tay/`) đã phủ gần như đủ; chỉ dựng mới cho luồng thay đổi lớn hoặc bản di động.
