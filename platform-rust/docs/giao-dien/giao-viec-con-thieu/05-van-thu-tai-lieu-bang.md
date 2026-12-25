# Gói 5 — Văn thư, kho tài liệu, bảng dữ liệu, bảng tin

> **Đọc `00-LUAT-CHUNG.md` của bộ `giao-viec-base-lark` trước**, sáu điều kiện XONG ở đó áp dụng nguyên vẹn cho gói này.
> Tổng việc: **123 mục** (30 Thiếu hẳn + 93 Một phần) trên 4 phân hệ.
> Nguồn duy nhất của danh sách: các bảng đối chiếu `platform-rust/docs/giao-dien/<phân-hệ>.md`, mục 2. Số dòng trong bảng là số hiệu mục — trích dẫn theo số đó.

## 1. Khối lượng

| Phân hệ | Bảng đối chiếu | Thiếu | Một phần | Mức phủ hiện tại |
|---|---|---:|---:|---:|
| `tables` — Bảng dữ liệu | `tables.md` (90 mục) | 2 | 6 | 94% |
| `drive` — Kho tài liệu | `drive.md` (88 mục) | 1 | 4 | 96% |
| `docs` — Văn thư | `docs.md` (101 mục) | 10 | 50 | 65% |
| `news` — Bảng tin | `news.md` (100 mục) | 17 | 33 | 66% |
| **Cộng** | | **30** | **93** | |

## 2. Mục Thiếu hẳn — làm trước

### `tables` — Bảng dữ liệu (2 mục)

- **tables.md #43** · *Điều hướng* — Chế độ xem và bộ lọc nằm trên địa chỉ (gửi được liên kết tới bảng đang lọc)
- **tables.md #49** · *Bản ghi* — **Kiểm tra trường bắt buộc ngay trên giao diện** trước khi gửi (báo lỗi tại từng ô)

### `drive` — Kho tài liệu (1 mục)

- **drive.md #87** · *Thống kê* — **Thanh so sánh trực quan** dung lượng giữa các không gian (cột tỷ lệ theo mức lớn nhất)

### `docs` — Văn thư (10 mục)

- **docs.md #6** · *VB đến – danh sách* — Tìm kiếm nâng cao (khối gập): cơ quan ban hành, ngày văn bản từ–đến, độ mật, hiệu lực, nhãn, một trường tùy chỉnh + giá trị
- **docs.md #7** · *VB đến – danh sách* — Chọn cột hiển thị (ghi nhớ theo máy): thêm Loại, Độ khẩn, Độ mật, Ngày hiệu lực, Hiệu lực, Nhãn, các trường tùy chỉnh
- **docs.md #35** · *VB đi – danh sách* — Tìm nâng cao: dãy số (chung / mật / riêng theo loại), ngày ban hành từ–đến, độ mật, hiệu lực, nhãn, trường tùy chỉnh
- **docs.md #62** · *VB nội bộ – sổ* — Quản lý sổ văn bản nội bộ: thêm/sửa/xóa sổ (mã, tên, viết tắt, hậu tố, có ghi mã phòng, loại áp dụng, thứ tự, đang dùng)
- **docs.md #74** · *Kho lưu trữ – mượn trả* — Bảng phiếu mượn theo nhóm: đang cho mượn / quá hạn / đã trả / tôi mượn
- **docs.md #83** · *Kho lưu trữ – liên thông* — Trên chi tiết văn bản đến/đi/nội bộ: thẻ "Hồ sơ lưu trữ" + nút "Đưa vào hồ sơ" (chọn hồ sơ đang lập hoặc lập mới)
- **docs.md #91** · *Cấp số* — "Tạo văn bản" từ số đã được cấp (mở biểu mẫu soạn VB đi / nội bộ, khóa loại – đơn vị – độ mật)
- **docs.md #93** · *Nhãn – trường tùy chỉnh* — Gắn nhãn cho văn bản; sửa "Thông tin bổ sung" (trường tùy chỉnh) ngay trên chi tiết
- **docs.md #95** · *Văn bản mật* — Hiện "Bảo vệ bí mật đến ngày …" + chỉ dẫn phạm vi lưu hành; trích yếu bị che trong danh sách/xuất tệp/phiếu in với người không có quyền
- **docs.md #96** · *Thiết lập* — Trường tùy chỉnh theo sổ/loại: thêm, sửa, xóa (tên, kiểu chữ/đoạn/số/ngày/danh sách chọn, lựa chọn, hướng dẫn, bắt buộc, đang dùng, thứ tự)

### `news` — Bảng tin (17 mục)

- **news.md #9** · *Danh sách* — Thẻ Hỏi – đáp: lọc chủ đề, đang theo dõi, đã gắn sao, có điểm thưởng, đã/chưa giải đáp
- **news.md #10** · *Danh sách* — Thẻ Sáng kiến: lọc theo trạng thái xét (Mới / Đang xem xét / Được áp dụng / Không áp dụng)
- **news.md #34** · *Chi tiết* — Xem danh sách người đã thích
- **news.md #38** · *Chi tiết* — Danh sách người đã xem (lần đầu, gần nhất, số lần)
- **news.md #42** · *Chi tiết* — Đăng ngay (bài nháp/hẹn giờ) · Ẩn bài đang đăng
- **news.md #50** · *Bình chọn* — Xem ai chọn từng lựa chọn (khi không ẩn danh)
- **news.md #54** · *Sự kiện* — Danh sách người đăng ký theo 3 nhóm (họ tên, phòng, thời điểm, ghi chú)
- **news.md #62** · *Hỏi – đáp* — Gắn sao câu hỏi (kèm số sao) · Theo dõi để nhận báo khi có trả lời
- **news.md #63** · *Hỏi – đáp* — Hiện chủ đề + chuyên gia của chủ đề + điểm thưởng treo / đã trao cho ai
- **news.md #65** · *Sáng kiến* — Tiến trình xét 3 bước + người xét, kết luận, ngày áp dụng, hiệu quả, lịch sử xét
- **news.md #77** · *Chủ đề hỏi – đáp* — Danh sách chủ đề: mô tả, chuyên gia, số câu hỏi; bấm tên để lọc câu hỏi; Theo dõi/bỏ theo dõi
- **news.md #78** · *Chủ đề hỏi – đáp* — Thêm/sửa/xóa chủ đề (tên, mô tả, chuyên gia trả lời, thứ tự)
- **news.md #87** · *Kho tri thức* — Khối "Nhãn phổ biến" (bấm để lọc)
- **news.md #90** · *Kho tri thức* — Theo dõi / bỏ theo dõi bài
- **news.md #91** · *Kho tri thức* — Đăng bản nháp bằng một nút
- **news.md #93** · *Kho tri thức* — Lịch sử phiên bản: xem nội dung một phiên bản, khôi phục thành bản hiện hành
- **news.md #95** · *Kho tri thức* — Quản lý chuyên mục tri thức (tên, mô tả, thứ tự, số bài)

## 3. Mục Một phần — gom theo nhóm màn hình

Mỗi dòng trong bảng đối chiếu ghi sẵn **thiếu đúng cái gì** trong ngoặc sau chữ "Một phần". Đọc đúng dòng đó rồi làm, đừng đoán.

**`tables` — Bảng dữ liệu** (6 mục): Nhập – bước 2 (2) · Bộ lọc (1) · Bảng (1) · Lưới (1) · Biểu mẫu (1)

**`drive` — Kho tài liệu** (4 mục): Bộ lọc (1) · Menu (1) · Trình soạn (1) · Sửa văn bản (1)

**`docs` — Văn thư** (50 mục): VB đến – chi tiết (7) · VB đi – chi tiết (5) · Kho lưu trữ – hồ sơ (5) · VB đi – danh sách (4) · Thiết lập (4) · VB nội bộ – chi tiết (3) · Cấp số (3) · VB đến – danh sách (2) · VB đến – vào sổ (2) · VB nội bộ – danh sách (2) · Kho lưu trữ – danh sách (2) · Sổ văn bản (2) · Thống kê (2) · Khung chung (1) · VB đến – phiếu (1) · VB đi – soạn (1) · VB nội bộ – soạn (1) · Hiệu lực – liên kết (1) · Văn bản mật (1) · Nhập Excel (1)

**`news` — Bảng tin** (33 mục): Danh sách (4) · Chi tiết (4) · Kho tri thức (4) · Thư viện (4) · Soạn bài (3) · Bình chọn (2) · Sự kiện (2) · Khung (1) · Hỏi – đáp (1) · Sáng kiến (1) · Kênh (1) · Duyệt bài (1) · Thùng rác (1) · Chuyên mục (1) · Điểm thưởng (1) · Xếp hạng (1) · Báo cáo (1)

## 4. Ranh giới riêng của gói này

- Văn bản: máy chủ **chỉ trả văn bản độ mật thường** (`secrecy = 'normal'`) cho các màn hình tổng hợp. Thêm tìm kiếm, xuất tệp hay xem trước thì giữ nguyên bộ lọc này — đừng gọi tuyến khác để lấy đủ hơn.
- Kho tài liệu và Bảng dữ liệu kiểm quyền **theo từng bản ghi**. Khi thêm xem trước, tải hàng loạt, hay chia sẻ, phải kiểm quyền từng tệp / từng dòng ở máy chủ chứ không dựa vào danh sách đã tải về.
- Bảng tin là nơi dễ lộ nhất vì ai cũng đọc được: không đưa dữ liệu nhân sự, lương, hồ sơ dân vào ô xem trước hay thông báo của bảng tin.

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
