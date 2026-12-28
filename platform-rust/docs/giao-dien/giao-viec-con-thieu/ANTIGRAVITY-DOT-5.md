# ANTIGRAVITY — ĐỢT 5: dựng lại bộ bản vẽ cho khớp màn hình thật

> **Việc này do chính đợt 4 của bạn chỉ ra.** `platform-rust/docs/lark/ra-soat/00-TONG-HOP.md` đã xếp
> hạng 24 bản vẽ cũ: 9 bản chỉ là **khung rỗng 120 dòng**, 7 bản **lạc hậu vừa–nặng**, và **23/24 bản
> còn nạp phông từ CDN ngoài**. Đợt 5 là đi làm đúng những gì bản rà soát đó đề nghị.

## 0. Ranh giới (không được vượt, kể cả khi chạy tự động)

**CHỈ được ghi vào 3 nơi:** `platform-rust/mockups/`, `platform-rust/docs/lark/`,
`platform-rust/docs/so-tay/`.

**TUYỆT ĐỐI KHÔNG chạm:** `hrm`, `payroll`, `citizen`, `gpmb`, `ipm` (5 phân hệ chứa dữ liệu cá nhân) —
không mở, không đọc, không nhắc tên màn hình của chúng. Cũng **không** chạm `crates/**`, `web/src/**`,
`migrations/**`, `scripts/**`, `.env`, `data/`, `data-demo/`.

**24 phân hệ được phép:** `admin` `assets` `attendance` `automation` `booking` `chat` `dashboard`
`delegation` `docs` `drive` `esign` `goals` `kpi` `meetings` `news` `onboarding` `portal` `recruit`
`requests` `tables` `tasks` `timeoff` `training` `workflow`.

**Không PII, không dữ liệu giả đội lốt thật.** Tên người trong bản vẽ dùng dạng *Nguyễn Văn A*,
*Trần Thị B*; số điện thoại `0900000xxx`; email `@example.test`. Không bịa số liệu rồi trình bày như
số liệu của Ban.

**Không sao chép Base/Lark.** Không bê bố cục, bảng màu, tên cổng, biểu tượng thương hiệu của họ.

## 1. Luật chung cho mọi bản vẽ đợt này

### 1.1. Dựng từ MÀN HÌNH THẬT, không bịa chức năng

Trước khi vẽ một phân hệ, **đọc `platform-rust/web/src/views/<phân hệ>/`** — đó là màn hình thật đang
chạy. Bản vẽ phải phản ánh: đúng các thẻ/tab có thật, đúng tên nút, đúng tên cột, đúng trạng thái.
**Không thêm chức năng hệ thống chưa có.** Nếu thấy nên có thêm gì thì **ghi vào
`platform-rust/docs/giao-dien/BASE-LARK-CON-THIEU.md`**, đừng vẽ nó như thể đã có.

Mỗi bản vẽ mở đầu bằng một khối chú thích HTML ghi: **đã đọc những tệp `.vue` nào** để dựng nó.

### 1.2. Phông tự lưu — KHÔNG CDN ngoài

Giao diện thật cố ý **không** gọi `fonts.googleapis.com` (xem `platform-rust/web/index.html` dòng 9:
*"Phong tu luu tru trong goi: he thong noi bo, khong goi ra fonts.googleapis.com"*). Hệ thống chạy
trong mạng nội bộ của cơ quan nhà nước — gọi ra CDN là **lộ lưu lượng và chết khi mất mạng ngoài**.

Mọi bản vẽ đợt này dùng đúng ngăn phông bạn đã dùng ở 10 bản vẽ điện thoại đợt 4:

```css
--font: "Be Vietnam Pro", "Segoe UI", system-ui, Roboto, sans-serif;
```

**Không** `<link>` tới `fonts.googleapis.com`, `fonts.gstatic.com`, `cdn.jsdelivr.net`, `unpkg.com`,
`cdnjs`. Không tải thư viện JS/CSS từ mạng. Mỗi bản vẽ là **một tệp HTML tự chứa**.

### 1.3. Chất lượng tối thiểu của một bản vẽ

- Đủ **trạng thái**: đang tải, rỗng (chưa có dữ liệu), lỗi (kèm nút *Tải lại*).
- Vùng chạm **≥ 44×44 px**; khoảng cách giữa hai mục bấm được ≥ 8 px.
- Tương phản chữ/nền đạt **4,5:1**; không truyền đạt ý nghĩa **chỉ bằng màu** (trạng thái phải có chữ).
- Chữ tiếng Việt theo **`platform-rust/docs/lark/TU-DIEN-THUAT-NGU.md` mục 2** (bạn viết ở đợt 4):
  *Tệp*, *Trạng thái*, *Tải lại*, *Phê duyệt*, *Từ chối*, *Trả lại*, *Sửa*, *Tệp đính kèm*.
- **Không dùng emoji làm biểu tượng.** Dùng SVG nội tuyến.

---

## GÓI 1 — Thay mới 9 bản vẽ khung rỗng (ưu tiên cao nhất)

`00-TONG-HOP.md` xếp 9 phân hệ này là *"Lạc hậu nặng — Thay mới hoặc bỏ (chỉ là khung 120 dòng)"*.
Dựng lại **từ đầu**, ghi đè tệp cũ:

| # | Tệp | Màn hình thật để đọc | Số tệp thật |
|---|---|---|---|
| 1 | `platform-rust/mockups/attendance.html` | `web/src/views/attendance/` | 12 |
| 2 | `platform-rust/mockups/dashboard.html` | `web/src/views/dashboard/` | 14 |
| 3 | `platform-rust/mockups/drive.html` | `web/src/views/drive/` | 14 |
| 4 | `platform-rust/mockups/esign.html` | `web/src/views/esign/` | 15 |
| 5 | `platform-rust/mockups/kpi.html` | `web/src/views/kpi/` | 26 |
| 6 | `platform-rust/mockups/onboarding.html` | `web/src/views/onboarding/` | 13 |
| 7 | `platform-rust/mockups/recruit.html` | `web/src/views/recruit/` | 25 |
| 8 | `platform-rust/mockups/timeoff.html` | `web/src/views/timeoff/` | 13 |
| 9 | `platform-rust/mockups/training.html` | `web/src/views/training/` | 24 |

Mỗi tệp phải bao được **mọi màn hình chính** của phân hệ (danh sách, chi tiết, biểu mẫu tạo/sửa, cấu
hình nếu có), không phải một ảnh chụp duy nhất. Tham khảo `admin.html` (1.447 dòng, bản bạn làm mới
28/12 và tự chấm *"Khớp cao — Giữ"*) làm mức chuẩn về độ đầy đủ.

**Lưu ý `kpi`:** đây là Đánh giá KPI theo **Quyết định 09** của Ban, không phải KPI chung chung. Đọc kỹ
màn hình thật, **đừng bịa thang điểm hay tiêu chí**.

**Lưu ý `esign`:** chỉ vẽ phần ký nội bộ và luồng trình ký. **Không** vẽ nội dung văn bản thật,
**không** vẽ chữ ký số thật của ai.

---

## GÓI 2 — Cập nhật lớn 7 bản vẽ

`00-TONG-HOP.md` xếp nhóm này là *"Lạc hậu vừa–nặng — Cập nhật lớn"*. Giữ phần còn đúng, bổ sung
những màn hình thật mà bản vẽ chưa có, bỏ những gì hệ thống không còn:

| # | Tệp | Dòng hiện tại | Số tệp thật | Ghi chú của chính bạn ở đợt 4 |
|---|---|---:|---:|---|
| 1 | `platform-rust/mockups/docs.html` | 181 | **36** | lệch nhiều nhất toàn hệ |
| 2 | `platform-rust/mockups/workflow.html` | — | **24** | 24 tệp thật |
| 3 | `platform-rust/mockups/assets.html` | 173 | 21 | |
| 4 | `platform-rust/mockups/tasks.html` | — | 20 | |
| 5 | `platform-rust/mockups/requests.html` | 198 | 17 | |
| 6 | `platform-rust/mockups/goals.html` | 162 | 16 | |
| 7 | `platform-rust/mockups/news.html` | 247 | 12 | |

Với mỗi tệp, **cập nhật luôn tệp rà soát tương ứng** `platform-rust/docs/lark/ra-soat/<phân hệ>.md`:
đổi mục đánh giá sang *"đã dựng lại 28/12"* và ghi còn lệch gì.

---

## GÓI 3 — 7 bản vẽ còn lại + gỡ sạch CDN khỏi toàn bộ 24 bản vẽ

### 3.1. Cập nhật 7 bản vẽ (mức vừa và nhẹ)

| Mức | Tệp |
|---|---|
| Cập nhật vừa | `booking.html` (185 dòng / 13 tệp thật), `delegation.html` (166 / 3), `portal.html` (153 / 5) |
| Cập nhật nhẹ | `meetings.html` (925 / 14), `chat.html` (842 / 25), `tables.html` (684 / 20), `automation.html` (600 / 14) |

**`portal.html`:** đợt 4 bạn đã ghi *"lưu ý trùng với `portal-workplace.html`"*. Hãy **chốt một bản**:
giữ bản nào, bỏ bản nào, và ghi lý do vào `ra-soat/portal.md`. Đừng để hai bản vẽ cùng tả một màn hình.

### 3.2. Gỡ CDN khỏi 23 bản vẽ còn dính

Đợt 4 bạn đếm: **23/24 bản vẽ cũ nạp phông từ CDN ngoài** (chỉ `admin.html` sạch). Những bản bạn dựng
lại ở gói 1–2 và 3.1 thì sạch luôn theo §1.2. Số còn lại: **mở từng tệp, bỏ mọi `<link>` CDN, thay bằng
ngăn phông ở §1.2.** Chỉ đụng phần phông — không nhân tiện sửa bố cục.

Xong thì tự kiểm và ghi kết quả thật vào `KQ-dot5.md`:

```powershell
Select-String -Path platform-rust\mockups\*.html -Pattern "fonts.googleapis|fonts.gstatic|jsdelivr|unpkg|cdnjs"
```

Phải trả về **rỗng**.

---

## GÓI 4 — Đếm lại từ điển cho đúng + 10 bản vẽ điện thoại đợt 2

### 4.1. Sửa phép đếm trong `TU-DIEN-THUAT-NGU.md` (KHÔNG đổi chữ chuẩn đã đề nghị)

Bảng ở **mục 2** có lỗi đếm thật. Kiểm lại toàn bộ `web/src` (trừ 5 phân hệ cấm) cho thấy:

| Biến thể bảng ghi là "đang dùng" | Thực tế |
|---|---|
| *Ghi lại* (1) | **0 lượt.** Chữ "ghi lại" nằm trong **câu mô tả** của `assets/AuditsTab.vue:17` (`message="…và ghi lại số sổ sách…"`), nút thật ghi `ok-text="Tạo đợt"` |
| *Hủy bỏ* (1) | **0 lượt.** Nằm trong tên phương thức thanh lý `'Phá dỡ, hủy bỏ'` (chữ thường), không phải nhãn nút |
| *Người phê duyệt* (1) | **0 lượt** trong toàn bộ `web/src` |
| *Phiếu đề xuất* (2) | **0 lượt** trong toàn bộ `web/src` |
| *Bộ phận* (2) | **1 lượt**, ở `config/modulesRegistry.js:123` (`label: 'Phòng / Bộ phận'`) |

Nguyên nhân: phép đếm **không phân biệt chữ hoa/thường** và **không tách nhãn nút khỏi câu văn mô tả**.

**Việc phải làm:**

1. Đếm lại cho đúng: phân biệt hoa/thường, và **tách riêng** ba loại — (a) **nhãn nút/cột/thẻ**
   (chuỗi hiển thị trong `<button>`, `title=`, `label:`, `ok-text=`), (b) **câu văn mô tả**
   (`message=`, chữ trong đoạn văn), (c) **tên hằng nghiệp vụ** trong `.js`. Chỉ loại (a) mới tính là
   "chữ trên nút".
2. Sửa cột *"Các biến thể đang dùng (số lượt khớp)"* của 19 dòng theo số đếm mới.
3. **GIỮ NGUYÊN cột "Chữ chuẩn đề nghị"** — đó là khuyến nghị, HCTH chưa quyết, bạn **không được tự
   đổi**. Riêng **dòng 6** (*Người duyệt / Người phê duyệt*) ghi thêm một câu: chữ
   *"Người phê duyệt"* hiện **chưa xuất hiện ở đâu trong giao diện**, nên đây là **đề xuất thêm chữ mới**
   chứ không phải sửa cho nhất quán — để HCTH biết mình đang quyết cái gì.
4. Thêm mục ngắn **"Cách đếm"** ghi rõ bạn đếm thế nào, để lần sau kiểm lại được.

### 4.2. Mười bản vẽ điện thoại đợt 2

Cùng chuẩn với đợt 4 (375 px, đủ trạng thái tải/rỗng/lỗi, chạm ≥ 44 px, không CDN):

| # | Tệp | Màn hình |
|---|---|---|
| 1 | `platform-rust/mockups/mobile/11-giao-viec.html` | Giao một việc mới cho người khác |
| 2 | `platform-rust/mockups/mobile/12-kho-tep.html` | Tìm và tải tệp trong Kho tệp |
| 3 | `platform-rust/mockups/mobile/13-bang-tin.html` | Đọc bảng tin nội bộ |
| 4 | `platform-rust/mockups/mobile/14-tra-tai-san-qr.html` | Quét mã QR tra cứu tài sản |
| 5 | `platform-rust/mockups/mobile/15-dang-ky-tap-huan.html` | Đăng ký khóa tập huấn |
| 6 | `platform-rust/mockups/mobile/16-muc-tieu-cua-toi.html` | Mục tiêu OKR của tôi |
| 7 | `platform-rust/mockups/mobile/17-cham-kpi.html` | Tự chấm KPI tháng (theo QĐ 09) |
| 8 | `platform-rust/mockups/mobile/18-uy-quyen.html` | Ủy quyền khi đi vắng |
| 9 | `platform-rust/mockups/mobile/19-dien-bieu-mau.html` | Điền nhanh biểu mẫu Bảng dữ liệu |
| 10 | `platform-rust/mockups/mobile/20-trang-chu.html` | Trang chủ cá nhân (thẻ tổng quan) |

---

## Báo cáo khi xong

Viết `platform-rust/docs/lark/KQ-dot5.md`: đã dựng/cập nhật tệp nào, đọc những màn hình thật nào để
dựng, kết quả lệnh kiểm CDN ở §3.2, phép đếm mới ở §4.1, và **việc cố ý không làm kèm lý do**.

Phát hiện hệ thống **thiếu** chức năng nào so với màn hình thật thì ghi vào
`platform-rust/docs/giao-dien/BASE-LARK-CON-THIEU.md`. Phát hiện **tuyến API trả lỗi** thì ghi vào
`platform-rust/docs/giao-dien/THIEU-API.md`. **Đừng tự sửa mã để chữa.**

**Hết gói 4 thì dừng và báo, đừng tự tìm việc ngoài bốn gói trên.**
