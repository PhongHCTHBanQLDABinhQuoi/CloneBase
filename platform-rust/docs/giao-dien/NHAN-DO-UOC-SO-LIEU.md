# Gắn nhãn `[ĐO]` và `[ƯỚC]` cho các con số trong bộ tài liệu đối chiếu

> Lập ngày **31/12/2026** (Đợt dài 9 — Việc 2).  
> **Quy ước:**  
> - **`[ĐO]`** = có cách kiểm lại lặp được (script, `git show`, bộ kiểm, Postman JSON, Lark SDK, đếm trực tiếp tệp). Bắt buộc ghi kèm **cách kiểm** và **mốc ngày**.  
> - **`[ƯỚC]`** = người viết nhìn rồi đoán / làm tròn / tự chấm chưa kiểm lại trên hệ thống chạy thật / thiếu công thức gốc. **Không** được chép sang tài liệu khác như "sự thật đã đo".

---

| Con số | Đang xuất hiện ở đâu | Nhãn | Cách kiểm lại *(hoặc vì sao là ƯỚC)* | Mốc ngày |
|---|---|---|---|---|
| **34 bộ kiểm, 0 lỗi, 4.709 phép** | `HANG-DOI.md`, `BAN-DO-SAN-PHAM.md`, `NHAT-KY-THAY-DOI.md` | **`[ĐO — ĐÃ CŨ]`** | Commit `2208b03` trên `origin/main` (chạy `gate-mod.ps1` trọn 34 bộ). **Lưu ý:** sau đó `main` đã gộp thêm `b1248f8` (A7), `0163262` (đợt 3), `a233494` (ghi cấu hình đợt 1) → **cần đo lại tổng phép hiện tại** | 30/12 23:33 |
| **Rust `web` 466/0, `core` 34/0, `dinh-tuyen` 4/0** | Commit `a233494` (`origin/main`) | **`[ĐO]`** | `git show --no-patch a233494` (tăng +11 phép `web` so với `455/0` ở commit `b1248f8`) | 31/12 02:56 |
| **46 mockup HTML (0 vi phạm kỹ thuật/tiếp cận/bàn phím)** | `mockups/chung/README.md` §6, `SOAT-BAN-PHIM.md` | **`[ĐO — kiểm tĩnh]`** | Chạy `audit_s8_final.py` trên `mockups/*.html`; *chưa kiểm pixel/NVDA trên Chromium thật* | 30/12 |
| **Tương phản vòng lấy nét: cũ `1.20–1.87:1` → mới `5.42–9.42:1`** | `mockups/chung/SOAT-BAN-PHIM.md` §1 | **`[ĐO]`** | Tính trực tiếp công thức độ sáng tương đối WCAG 2.1 (`calc_focus.py`) từ mã hex trong `tokens.css` | 30/12 |
| **RAM private ~29–30 MB / tiến trình Rust (tải nhẹ)** | `A5-BA-CACH-DINH-TUYEN.md:21`, `GIOI-THIEU-SAN-PHAM.md:52` | **`[ĐO — tải nhẹ]`** | Đo trên CSDL trống + 180 yêu cầu đọc; *tải thật nhiều người dùng sẽ cao hơn* | 30/12 |
| **Base API công khai: `176` endpoint thực / `182` mục thô (27 phân hệ, `0/176` tạo khuôn)** | `DOI-CHIEU-BASE-API.md`, `00-CHI-MUC-DOI-CHIEU.md` | **`[ĐO]`** | Tải & đếm trực tiếp 13 tệp Postman JSON công khai (`DOI-CHIEU-BASE-API.md` §4 script tái lập) | 30/12 |
| **Base `Workflow = 14`, `Request = 10`, `Service = 22 thực (28 thô, 13 ghi + 1 xóa)`** | `DOI-CHIEU-BASE-API.md`, `DOI-CHIEU-API-WORKFLOW.md`, `DOI-CHIEU-API-REQUEST.md` | **`[ĐO]`** | Postman JSON công khai *(thay cho số cũ `12`, `9`, `11`/`chín ghi` còn sót trong `DOI-CHIEU-API-TABLE.md:53–54` và `DOI-CHIEU-SERVICE-PROCESS.md:373`)* | 30/12 |
| **Lark 19 nhóm đo lại = `980` endpoint (`bitable+base`: `24/52 = 46,2%` dựng khuôn)** | `DOI-CHIEU-LARK-CON-LAI.md`, `BANG-DOI-CHIEU-CUOI.md:28` | **`[ĐO]`** | Đếm trực tiếp định nghĩa route từ `larksuite/node-sdk` (chỉ tính **19 nhóm** của đợt 30/12) | 30/12 |
| **Lark 30/59 nhóm đã tải = `1.454` endpoint** | `DOI-CHIEU-LARK.md:27–28` | **`[ĐO]`** | Đếm trực tiếp trên **30 nhóm** SDK tải ngày 29/12 *(khác phạm vi 19 nhóm ở dòng trên)* | 29/12 |
| **4.848 câu SQL / 246 chỗ `settings` / 38 khóa duy nhất** | `SOAT-MOT-CO-QUAN.md:10–12` | **`[ĐO]`** | Quét mã nguồn `platform-rust/crates` mốc 29/12 | 29/12 |
| **71 chỗ đóng cứng ban đầu** *(thay `86`)* | `song-song/KIEM-KE-DONG-CUNG-TEN.md:3,5` | **`[ĐO]`** | Quét mã sản phẩm (đã loại `12` chỗ `#[cfg(test)]` và `3` chú thích); tiến độ gỡ ghi nhận: đợt 1 `22`, đợt 2 `24`, đợt 3 `13` *(tổng `59` — chênh `12` cần đối chiếu phần cố ý giữ lại)* | 30–31/12 |
| **88 dòng mã còn chứa `"Phòng HCTH"` (`~76` thông báo gửi người dùng)** | Commit `0163262` (`origin/main`) | **`[ĐO]`** *(riêng `~76` là tách phân loại làm tròn)* | `git show --no-patch 0163262` (`11` thông báo lỗi, vài dòng luật đổi tên, **`~76`** thông báo gửi người dùng — chưa gỡ) | 31/12 02:38 |
| **`2.297 / 2.297` (0 việc thiếu `/ui ↔ /app`)** | `CON-THIEU.md:7,48` | **`[ĐO — tự chấm]`** | `node platform-rust/scripts/sinh-con-thieu.mjs` đọc 29 bảng tự chấm ngày 28/12. *Không phải so với Base/Lark; chưa kiểm lại bằng trình duyệt thật* | 28/12 |
| **`≈ 84%` trên 2.297 chức năng (`1.687` Có, `480` Một phần, `130` Thiếu)** | `DANH-SACH-TONG-HOAN-THANH.md:18,50` | **`[ĐO — mốc cũ]`** | Phép tính `(1.687 + 480 × 0,5) / 2.297 = 83,9%` từ 29 bảng tự chấm ngày 25/12 | 25/12 |
| **`178` mục khoảng cách Base/Lark (`100` Xong, `28` Một phần, `28` Còn làm, `16` Bỏ qua, `6` Chờ quyết)** | `BASE-LARK-CON-THIEU.md:18–25` | **`[ĐO — có lệch nội bộ]`** | Cộng từ §4 của 28 tệp `giao-dien/*.md`; **lệch:** `tasks` đổi trạng thái ghi cả Xong lẫn chưa trừ khỏi `28` (xem `MAU-THUAN-GIUA-CAC-BAN-DOI-CHIEU.md` #3) | 28–29/12 |
| **`~1.430 / ~1.445` tuyến API cấp phân hệ (≈ 99%)** | `DANH-SACH-TONG-HOAN-THANH.md:13` | **`[ƯỚC]`** | Chính tài liệu dùng dấu `~` cả tử lẫn mẫu, không kèm lệnh tái lập; mốc 25/12 đã cũ sau nhiều đợt gộp | 25/12 |
| **`khoảng 80%` giao diện `/ui` phủ bản cũ** | `GIAO-VIEC-HOAN-THIEN-UI.md:5` | **`[ƯỚC — mốc cũ]`** | Câu ước lượng sơ bộ ngày 25/12 từ 27 bảng (khi chưa gom đủ 29 bảng) | 25/12 |
| **`≈ 92%` `assets` so với Base Asset** | `assets.md:150` | **`[ƯỚC — không kiểm được]`** | Không nêu công thức, dẫn tệp `docs/song-song/doi-chieu-base-D-nentang.md`, đồng thời lệch với chính dòng `:140,143` ngay phía trên | ≤ 28/12 |
| **Số màn hình cấu hình Base & Lark (chỉ ghi `≥ 18 mục con`, `~18 công tắc`)** | `DEM-MAN-CAU-HINH.md`, `CON-BAO-NHIEU-NUA.md:24` | **`[ƯỚC — cận dưới]`** | Chỉ đếm được phần lộ ra trên tài liệu trợ giúp công khai (không có tài khoản quản trị Base/Lark để đếm đủ) | 30/12 |
| **% tổng thể hoàn thành so với toàn bộ Base / Lark** | `CON-BAO-NHIEU-NUA.md` | **Không có số** | **Chưa đo được** — không được bịa một con số `%` duy nhất gộp những thứ khác đơn vị | 31/12 |
