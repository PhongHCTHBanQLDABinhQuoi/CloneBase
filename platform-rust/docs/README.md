# Mục lục tài liệu `platform-rust/docs/`

> Cập nhật **30/12/2026** (Đợt dài 7 — Việc 2). Mỗi dòng chỉ nói **khi nào cần đọc tệp đó** (không
> tóm tắt nội dung). Tệp vùng cấm (dân cư, GPMB, nhân sự, chấm công, lương, bảo hiểm, tuyển dụng)
> không liệt kê chi tiết tại đây.

---

## 1. Bắt đầu từ đâu (đọc trước tiên)

- [giao-dien/GIOI-THIEU-SAN-PHAM.md](giao-dien/GIOI-THIEU-SAN-PHAM.md) — khi một cơ quan mới đang cân nhắc dùng và cần biết cả phần làm được lẫn **chưa làm được**.
- [giao-dien/BAN-DO-SAN-PHAM.md](giao-dien/BAN-DO-SAN-PHAM.md) — khi cần nhìn một lần vị thế của cả 29 phân hệ (mạnh riêng, ngang tầm, hay thua đối thủ).
- [giao-dien/CON-BAO-NHIEU-NUA.md](giao-dien/CON-BAO-NHIEU-NUA.md) — khi HCTH hỏi *"còn bao nhiêu % nữa?"* và cần trả lời bằng bốn thước đo tách biệt.
- [00-PHASE1-NEN-TANG.md](00-PHASE1-NEN-TANG.md) — khi cần nắm khung Phase 1 (đa cơ quan → nhân khuôn → bù độ sâu).
- [NHAT-KY-THAY-DOI.md](NHAT-KY-THAY-DOI.md) — khi muốn biết gần đây phần mềm vừa thêm gì, sửa gì (viết cho người dùng đọc).

---

## 2. Đối chiếu Base & Lark (bằng chứng đo đạc)

- [giao-dien/00-CHI-MUC-DOI-CHIEU.md](giao-dien/00-CHI-MUC-DOI-CHIEU.md) — khi cần tra nhanh đường dẫn của mọi bản đối chiếu `DOI-CHIEU-*.md`.
- [giao-dien/BANG-DOI-CHIEU-CUOI.md](giao-dien/BANG-DOI-CHIEU-CUOI.md) — khi cần hiểu kết luận kiến trúc rút ra từ Base × Lark × CloneBase.
- [giao-dien/DOI-CHIEU-BASE-API.md](giao-dien/DOI-CHIEU-BASE-API.md) — khi cần kiểm số endpoint API công khai của 27 phân hệ Base (176 thực / 0 tạo khuôn).
- [giao-dien/DOI-CHIEU-LARK-CON-LAI.md](giao-dien/DOI-CHIEU-LARK-CON-LAI.md) — khi cần kiểm số endpoint 19 nhóm Lark SDK (980 endpoint, gồm `bitable`+`base` 24/52 dựng khuôn).
- [giao-dien/TABLES-BAT-KIP-BITABLE.md](giao-dien/TABLES-BAT-KIP-BITABLE.md) — khi chuẩn bị giao việc kỹ thuật nâng cấp `tables` để bắt kịp Lark `bitable`.
- [giao-dien/DEM-MAN-CAU-HINH.md](giao-dien/DEM-MAN-CAU-HINH.md) — khi cần so số màn hình cấu hình quản trị thay vì chỉ đếm endpoint.
- [giao-dien/SO-GIAO-DIEN-5-PHAN-HE.md](giao-dien/SO-GIAO-DIEN-5-PHAN-HE.md) — khi soi sâu 5 phân hệ cấu hình nặng nhất (`workflow`, `assets`, `tasks`, `goals`, `booking`).
- [giao-dien/SO-GIAO-DIEN-10-PHAN-HE-NUA.md](giao-dien/SO-GIAO-DIEN-10-PHAN-HE-NUA.md) — khi soi tiếp 10 phân hệ nghiệp vụ hằng ngày (`requests` → `automation`).
- [giao-dien/SO-GIAO-DIEN-CON-LAI.md](giao-dien/SO-GIAO-DIEN-CON-LAI.md) — khi soi 7 phân hệ cuối (`admin`, `portal`, `dashboard`, `delegation`, `kpi`, `onboarding`, `ipm`).
- [giao-dien/NHAT-KY-SOAT-SO-LIEU.md](giao-dien/NHAT-KY-SOAT-SO-LIEU.md) — khi nghi ngờ hai tài liệu ghi số khác nhau hoặc cần xem các mâu thuẫn đang chờ quyết định.
- [giao-dien/MAU-THUAN-GIUA-CAC-BAN-DOI-CHIEU.md](giao-dien/MAU-THUAN-GIUA-CAC-BAN-DOI-CHIEU.md) — khi cần xem đầy đủ 13 chỗ hai tệp đối chiếu nói ngược nhau (chưa tự hòa giải) và ai cần quyết.
- [giao-dien/NHAN-DO-UOC-SO-LIEU.md](giao-dien/NHAN-DO-UOC-SO-LIEU.md) — khi cần phân biệt con số nào **`[ĐO]`** (có cách kiểm lại) và con số nào **`[ƯỚC]`**.

---

## 3. Thiết kế giao diện & Mockup

- [../../mockups/chung/README.md](../../mockups/chung/README.md) — khi dựng mockup mới và cần dùng đúng bộ design tokens (tự chứa, không nạp phông Google).
- [../../mockups/chung/SOAT-TIEP-CAN.md](../../mockups/chung/SOAT-TIEP-CAN.md) — khi kiểm tương phản 4.5:1, vùng bấm 44×44px, nhãn ô nhập và `aria-label` trên toàn bộ **46 mockup** (38 đã soát/sửa + 8 mới Đợt 7 dựng sẵn theo chuẩn).
- [../../mockups/chung/SOAT-BAN-PHIM.md](../../mockups/chung/SOAT-BAN-PHIM.md) — khi kiểm điều hướng bàn phím (`:focus-visible`, thứ tự Tab, `<button>` thay `<div>`, `<th scope="col">`) trên toàn bộ 46 mockup.
- [../../mockups/chung/SOAT-DIEN-THOAI.md](../../mockups/chung/SOAT-DIEN-THOAI.md) — khi kiểm bố cục điện thoại bề ngang 375px và cuộn riêng bảng rộng trên toàn bộ 46 mockup.
- [../../mockups/chung/KIEU-IN.md](../../mockups/chung/KIEU-IN.md) — khi kiểm kiểu in A4 (`@media print`) cho 14 màn văn bản/báo cáo/biên bản và lý do 32 màn còn lại không cần kiểu in riêng.
- [giao-dien/MOCKUP-MAT-PHANG-DA-CO-QUAN.md](giao-dien/MOCKUP-MAT-PHANG-DA-CO-QUAN.md) — khi cần nắm giả định và câu hỏi chờ chốt cho các màn A2–A6.
- [giao-dien/CON-THIEU.md](giao-dien/CON-THIEU.md) — khi muốn tra độ phủ giao diện mới `/ui` so với giao diện cũ `/app` (**không** phải so với Base/Lark).
- [lark/README.md](lark/README.md) — khi cần xem bộ đặc tả thiết kế phong cách Lark cũ *(lưu ý liên kết dòng 25 đang ghi nhận gãy tại `NHAT-KY-SOAT-SO-LIEU.md` §7.1)*.

---

## 4. Vận hành, triển khai đa cơ quan & sổ tay

- [huong-dan/SO-TAY-NGUOI-DUNG.md](huong-dan/SO-TAY-NGUOI-DUNG.md) — khi hướng dẫn cán bộ/chuyên viên dùng 5 phân hệ hằng ngày.
- [huong-dan/SO-TAY-QUAN-TRI-CO-QUAN.md](huong-dan/SO-TAY-QUAN-TRI-CO-QUAN.md) — khi một người quản trị cơ quan mới cần thiết lập từ đầu và biết dấu hiệu nhận biết khi hỏng.
- [huong-dan/SO-TAY-VAN-HANH.md](huong-dan/SO-TAY-VAN-HANH.md) — khi quản trị máy chủ cần cài đặt, sao lưu, **phục hồi**, nâng cấp hoặc theo dõi lỗi.
- [giao-dien/A5-BA-CACH-DINH-TUYEN.md](giao-dien/A5-BA-CACH-DINH-TUYEN.md) — khi triển khai bộ định tuyến tên miền `dinh-tuyen` theo Cách A (mỗi cơ quan một tiến trình).
- [giao-dien/DUONG-DI-CO-QUAN-MOI.md](giao-dien/DUONG-DI-CO-QUAN-MOI.md) — khi cần rà 12 bước đưa cơ quan thứ 2 từ trắng tới vận hành và xem tuyến nào còn ở Node.
- [giao-dien/KE-HOACH-CHUYEN-DUONG-GHI.md](giao-dien/KE-HOACH-CHUYEN-DUONG-GHI.md) — khi lập kế hoạch chuyển nốt đường ghi cấu hình (`settings`, `mail`, `logo`) sang Rust.
- [giao-dien/QUYET-DINH-DA-DON-VI.md](giao-dien/QUYET-DINH-DA-DON-VI.md) — khi cần đọc nguyên văn quyết định Y1–Y4 của HCTH ngày 29/12 về mô hình đa cơ quan.

---

## 5. Phối hợp song song & kiểm kê kỹ thuật

- [song-song/HANG-DOI.md](song-song/HANG-DOI.md) — khi kiểm hàng việc đang mở hoặc mới gộp giữa các lane.
- [song-song/00-PHOI-HOP.md](song-song/00-PHOI-HOP.md) — khi mới mở một lane mới và cần quy tắc phối hợp, tránh đụng nhau.
- [song-song/KIEM-KE-DONG-CUNG-TEN.md](song-song/KIEM-KE-DONG-CUNG-TEN.md) — khi rà hoặc gỡ chỗ đóng cứng tên cơ quan (**71** ban đầu; đã gỡ 3 đợt `22+24+13`, còn **`~76` thông báo `"Phòng HCTH"`** chưa gỡ).
- [song-song/NUOT-LOI-TRUY-VAN.md](song-song/NUOT-LOI-TRUY-VAN.md) — khi kiểm kê các chỗ nuốt lỗi truy vấn CSDL cần vá dần.
- [song-song/LOI-500-AM-THAM.md](song-song/LOI-500-AM-THAM.md) — khi gặp lỗi máy chủ trả 500 âm thầm không rõ nguyên nhân.
- [song-song/CON-ROI-XUONG-NODE.md](song-song/CON-ROI-XUONG-NODE.md) — khi kiểm xem tuyến nào vẫn đang đi qua Node proxy thay vì Rust.
- [giao-dien/DANH-SACH-TONG-HOAN-THANH.md](giao-dien/DANH-SACH-TONG-HOAN-THANH.md) — khi cần đối chiếu danh sách đủ 29 mã phân hệ và ảnh chụp hoàn thành mốc 25/12.
