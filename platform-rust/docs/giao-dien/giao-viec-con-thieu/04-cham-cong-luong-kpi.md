# Gói 4 — Chấm công, nghỉ phép, lương, mục tiêu, KPI

> **Đọc `00-LUAT-CHUNG.md` của bộ `giao-viec-base-lark` trước**, sáu điều kiện XONG ở đó áp dụng nguyên vẹn cho gói này.
> Tổng việc: **119 mục** (20 Thiếu hẳn + 99 Một phần) trên 5 phân hệ.
> Nguồn duy nhất của danh sách: các bảng đối chiếu `platform-rust/docs/giao-dien/<phân-hệ>.md`, mục 2. Số dòng trong bảng là số hiệu mục — trích dẫn theo số đó.

## 1. Khối lượng

| Phân hệ | Bảng đối chiếu | Thiếu | Một phần | Mức phủ hiện tại |
|---|---|---:|---:|---:|
| `payroll` — Lương | `payroll.md` (81 mục) | 0 | 7 | 95% |
| `goals` — Mục tiêu | `goals.md` (44 mục) | 0 | 3 | 96% |
| `attendance` — Chấm công | `attendance.md` (62 mục) | 2 | 26 | 75% |
| `timeoff` — Nghỉ phép | `timeoff.md` (74 mục) | 7 | 27 | 72% |
| `kpi` — KPI | `kpi.md` (85 mục) | 11 | 36 | 65% |
| **Cộng** | | **20** | **99** | |

## 2. Mục Thiếu hẳn — làm trước

### `attendance` — Chấm công (2 mục)

- **attendance.md #6** · *Của tôi – số liệu* — Dải cảnh báo đỏ khi đủ điều kiện hạ bậc xếp loại do đi muộn/về sớm nhiều lần
- **attendance.md #40** · *Bảng công tháng* — Bấm một người để mở lịch công chi tiết của người đó

### `timeoff` — Nghỉ phép (7 mục)

- **timeoff.md #9** · *Danh sách – lọc* — Lọc theo một người (thẻ tên có nút bỏ lọc; đến từ liên kết ở màn khác)
- **timeoff.md #35** · *Chi tiết đơn* — Thẻ quỹ nghỉ bù của người nộp (còn, đã dùng, chờ duyệt)
- **timeoff.md #53** · *Quỹ phép* — Danh sách đơn trừ phép trong năm (thời gian, loại, trừ quỹ nào, số ngày, trạng thái) + bảng số ngày đã duyệt theo từng loại
- **timeoff.md #55** · *Quỹ phép – nghỉ bù* — HCTH cộng nghỉ bù thủ công (ngày phát sinh, số giờ, căn cứ)
- **timeoff.md #56** · *Quỹ phép – nghỉ bù* — HCTH thu hồi một khoản nghỉ bù (bắt buộc lý do)
- **timeoff.md #62** · *Quỹ phép – HCTH* — Nhập quỹ phép hàng loạt bằng cách dán bảng từ Excel: chọn năm, cột đích, ghi đè hay cộng thêm → bảng xem trước (trước/sau, dòng lỗi) → áp dụng
- **timeoff.md #65** · *Sổ biến động* — Báo cáo biến động: bảng tổng hợp theo người + quỹ (cộng, trừ, thuần) và bảng chi tiết phân trang 50 dòng; lọc năm, phòng, quỹ, loại biến động

### `kpi` — KPI (11 mục)

- **kpi.md #9** · *Phiếu của tôi* — Nút **Mở kỳ đánh giá** ngay trang đầu khi có quyền quản lý
- **kpi.md #14** · *Chi tiết kỳ* — 4 ô thống kê (tổng phiếu / chưa nộp / đang xử lý / đã duyệt) và hàng đếm theo xếp loại HTXS – HTT – HT – KHT
- **kpi.md #21** · *Chi tiết kỳ* — Dòng "Thẩm quyền: Chủ tịch UBND phường" trên phiếu của Giám đốc, ngay trong danh sách
- **kpi.md #24** · *Phiếu đánh giá* — Băng cảnh báo của mẫu phiếu (`form.warning`, ví dụ mẫu dành cho nhóm hỗ trợ, phục vụ)
- **kpi.md #29** · *Phiếu đánh giá* — Xem trước tổng điểm, xếp loại, TNTT **ngay khi gõ** (cộng trong trình duyệt theo cột đang chấm)
- **kpi.md #34** · *Phiếu đánh giá* — Thẻ **"Dữ liệu gợi ý"**: số việc được giao, hoàn thành, đúng hạn, sớm hạn, quá hạn còn mở, đạt chất lượng; sáng kiến; ghi chú nguồn; liên kết mở danh sách công việc tương ứng
- **kpi.md #39** · *Phiếu đánh giá* — Bình luận trao đổi trên phiếu
- **kpi.md #45** · *Sổ vi phạm* — Đoạn chú thích cuối bảng: ngưỡng hạ 01 bậc, trần 10 điểm trừ bổ sung mỗi tháng (chỉ nhóm I), cách cộng văn bản phê bình theo quý
- **kpi.md #48** · *Sổ vi phạm* — Bình luận trên một dòng vi phạm
- **kpi.md #52** · *Tổng hợp quý* — 4 ô thống kê theo xếp loại và bảng **gom nhóm theo phòng** có số thứ tự
- **kpi.md #60** · *So sánh kỳ* — **Biểu đồ** điểm qua các kỳ: cột hoặc đường (có nút đổi kiểu), đường ngưỡng 90 – 75 – 50, nhãn giá trị trên từng điểm, chú giải các chuỗi (cá nhân / bình quân phòng / bình quân toàn Ban)

## 3. Mục Một phần — gom theo nhóm màn hình

Mỗi dòng trong bảng đối chiếu ghi sẵn **thiếu đúng cái gì** trong ngoặc sau chữ "Một phần". Đọc đúng dòng đó rồi làm, đừng đoán.

**`payroll` — Lương** (7 mục): Thu nhập năm của tôi (2) · Kỳ lương — danh sách (1) · Bảng lương của kỳ (1) · Phiếu lương của tôi (1) · Quyết toán thuế (1) · Soạn mẫu (1)

**`goals` — Mục tiêu** (3 mục): Trang chính (1) · Theo phòng (1) · Tạo mục tiêu (1)

**`attendance` — Chấm công** (26 mục): Đề xuất – Phê duyệt (3) · Phân ca (2) · Bảng công tháng (2) · Bảng công tháng – xác nhận (2) · Của tôi – thẻ hôm nay (1) · Của tôi – số liệu (1) · Của tôi – lịch tháng (1) · Của tôi – chi tiết ngày (1) · Của tôi – nút (1) · Đề xuất chấm công (1) · Làm thêm giờ (1) · Chi tiết đề xuất chấm công (1) · Chi tiết làm thêm (1) · Phân ca – lưới (1) · Phân ca – gán ca (1) · Không sẵn sàng (1) · Bảng công tháng – duyệt (1) · In bảng công (1) · Thiết lập – nhóm (1) · Thiết lập – ký hiệu (1) · Thiết lập – nhập máy chấm công (1)

**`timeoff` — Nghỉ phép** (27 mục): Chi tiết đơn (4) · Biểu mẫu đăng ký (3) · Loại nghỉ (3) · Lịch vắng mặt (2) · Lịch tổng quan (2) · Mẫu in đơn (2) · Danh sách – bảng (1) · Tạo hộ (HCTH) (1) · Duyệt (1) · Hủy đơn (1) · In đơn (1) · Quỹ phép (1) · Quỹ phép – nghỉ bù (1) · Quỹ phép – toàn cơ quan (1) · Quỹ phép – HCTH (1) · Sổ biến động (1) · Báo cáo (1)

**`kpi` — KPI** (36 mục): Phiếu đánh giá (9) · Phiếu của tôi (4) · Sổ vi phạm (4) · Đánh giá năm (3) · Bảng sản phẩm (3) · Kỳ đánh giá (2) · Chi tiết kỳ (2) · So sánh kỳ (2) · Ma trận 9 ô (2) · Điều hướng (1) · Tổng hợp quý (1) · Đánh giá đồng nghiệp (1) · Sản phẩm công việc (1) · Danh mục chuẩn (1)

## 4. Ranh giới riêng của gói này

- Bảng lương là dữ liệu nhạy cảm nhất của cơ quan: mỗi người chỉ xem được phiếu lương của chính mình trừ khi có quyền rõ ràng. Thêm màn hình tổng hợp, biểu đồ hay xuất tệp đều phải kiểm **per-object** ở máy chủ.
- KPI phải bám quy chế đã chốt của Ban (trong đó có quyết định **giữ mức Đột xuất = 12**). Không tự đổi công thức, trọng số hay thang điểm; chỗ nào thấy quy chế và mã lệch nhau thì **ghi chú lại để người quyết**, không tự sửa.
- Nghỉ phép: chỉ đơn **đã duyệt** mới hiện ra ngoài phạm vi người nộp; lịch nghỉ của cả Ban chỉ trả mức bận/rảnh và loại nghỉ, không trả lý do.

## 5. Cấm (nhắc lại, đủ cả ở 00-LUAT-CHUNG.md)

- Không gọi cổng **8080 / 8081** — đó là hệ thống đang chạy thật với cơ sở dữ liệu thật.
- Không chạm `.env`, `data/`, `data-demo/`, `migrations/0007_assets.sql`.
- Không nới lỏng phân quyền để màn hình chạy được. Thấy vướng quyền thì ghi chú lại, để người quyết.
- Không dựng dữ liệu giả để màn hình trông có số. Trống thì để trạng thái rỗng.
- Không đưa tên thật, tài khoản, số điện thoại của cán bộ hay người dân vào mã, tài liệu, thông điệp commit hay báo cáo — kho này **công khai**.
- Không `push --force`, không viết lại lịch sử, không thêm thư viện mới.

## 6. Khi làm xong một mục

1. Sửa đúng dòng đó trong bảng đối chiếu: `**Thiếu**` hoặc `**Một phần**` → `**Có**`, và viết lại ô ghi chú cho đúng thực tế.
2. Cập nhật dòng đếm ở mục 1 của bảng (Có / Một phần / Thiếu / mức phủ) và ghi **"chấm lại <ngày> <giờ>"**.
   Ghi cả giờ là bắt buộc: ngày 25/12 đã có hai bảng chấm **trước** lần gộp 11 phút rồi báo thiếu 31 mục vốn đã làm xong — mất nửa buổi rà lại.
3. Commit theo từng cụm chức năng, đừng dồn một commit cho cả gói.
