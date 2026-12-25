# NHIỆM VỤ 4 — 5 phân hệ có DỮ LIỆU CÁ NHÂN (33 việc)

## ⛔ KHÔNG GIAO ANTIGRAVITY
`CLAUDE.md` §4: Antigravity gửi dữ liệu về Google nên không được chạm module dân / gpmb / hrm / lương.
Nhiệm vụ này chỉ giao cho phiên chạy TẠI MÁY.

Kho: `D:\code banqlda\CloneBase` — CloneBase, dựng lại Base.vn cho Ban QLDA ĐTXD phường Bình Quới.
Giao diện Vue 3 ở `platform-rust/web`. Máy chủ Rust/Axum (CHỈ ĐỌC, không sửa).

Tạo worktree riêng rồi làm trong đó:
    git -C "D:\code banqlda\CloneBase" worktree add -b fe/pii "D:\code banqlda\CloneBase-fepii" main

Danh sách việc: `platform-rust/docs/giao-dien/{hrm,citizen,payroll,ipm,gpmb}.md`, mọi dòng cột `/ui`
ghi **Thiếu** hoặc **Một phần**.

## Việc, theo thứ tự ưu tiên
1. **`hrm` (14 việc, phủ 62%)** — mất khối tóm tắt 8 ô đầu hồ sơ (hợp đồng hiện hành, nâng bậc dự kiến,
   tình trạng + mốc tạm nghỉ) và mất TOÀN BỘ tô cảnh báo hạn ở mọi bảng (hợp đồng còn ≤30 ngày in đỏ đậm,
   nâng bậc còn ≤60 ngày in cam). Đây đúng là phần việc hằng ngày của Phòng HC-TH. Thiếu cả nút In hồ sơ.
   Ba lỗi đã biết: ô "Nhóm lý do nghỉ việc" không nạp options nên không tạo được lý do mới; lưu định biên
   chỉ gửi dòng khác `null` nên KHÔNG bỏ được định biên đã đặt; biểu mẫu sửa hồ sơ không gửi `check_required`
   nên bỏ qua trường tùy chỉnh bắt buộc. Hộp "Tạo văn bản" mất 5 ô biến (`so_quyet_dinh`, `ngay_ky`,
   `ngay_hieu_luc`, `den_ngay`, `noi_dung`) nên văn bản tạo ra thiếu số và ngày.
2. **`citizen` (9 việc, phủ 81%)** — mất TOÀN BỘ bản in sổ sách phải lưu theo quy định: sổ tiếp công dân
   (8 cột), sổ theo dõi tiếp nhận xử lý đơn thư (10 cột), lịch tiếp công dân tháng, báo cáo định kỳ theo
   thể thức văn bản. Và `citizen` hiện KHÔNG có liên kết sâu nào — 13 đường dẫn cũ mất trắng.
3. **`payroll` (5)** — thiếu thẻ "ước tính quyết toán thuế năm"; lưới bảng lương vẫn phải sửa qua ngăn kéo từng người.
4. **`ipm` (3)** — không in được báo cáo (thiếu tên cơ quan, ngày lập, kỳ, 2 ô chữ ký — thứ phải nộp lên quận).
5. **`gpmb` (2)** — báo cáo tiến độ chưa in được, chưa có thanh phễu 6 chặng.

## Luật bắt buộc — NGHIÊM hơn các nhiệm vụ khác
- CHỈ sửa trong `platform-rust/web/**`, CHỈ 5 phân hệ trên.
  KHÔNG chạm `crates/**`, `server/**`, `public/**`, `.env`, `data/`, `data-demo/`.
- **Trường bị che phải giữ nguyên cách che.** Máy chủ che theo 3 mức, đọc kỹ trước khi sửa:
  - `hrm`: `strip_sensitive()` **XÓA HẲN KHÓA** khỏi JSON (không thay bằng `***`) ⇒ giao diện KHÔNG được
    render "—" như dữ liệu trống. `GET /api/hrm/people` LUÔN cắt trường nhạy cảm, kể cả với HR.
    `counts.*` trả `null` (không phải 0) khi thiếu quyền. Giấy tờ `hidden_from_self` bị lọc khỏi danh sách
    khi chính chủ tự xem — đừng hiển thị lại.
  - `citizen`: 3 mức che — `identity_visible` (họ tên → "(Được giữ bí mật)", địa chỉ/điện thoại/CCCD → `null`,
    `hidden: true`), `cccd_visible` (CCCD → `********1234`), và cột `name_norm`/`id_norm` KHÔNG BAO GIỜ được trả.
    Tệp đính kèm → danh sách rỗng + `files_hidden`.
- **admin `*` KHÔNG vượt quyền**: `hrm.has_sensitive` và 5 quyền của `citizen` đều so khớp đúng mã quyền.
  Đừng thêm bất cứ nhánh nào kiểu "là admin thì cho xem".
- **TUYỆT ĐỐI không đưa dữ liệu thật ra ngoài**: không `console.log`, không gửi sang dịch vụ bên thứ ba,
  không chép dữ liệu thật vào tài liệu hay commit, không để dữ liệu nghiệp vụ trong `localStorage`.
- Không bịa dữ liệu. Thiếu tuyến API thì ghi `docs/giao-dien/THIEU-API.md`.
- Hai việc đã biết là THIẾU Ở MÁY CHỦ, đừng cố vá ở giao diện: `GET /api/hrm/people/{uid}` trả `leave: null`
  cố định (chưa nối quỹ phép của `timeoff`); bàn giao nhân sự chưa có tuyến Rust nào.

## Thử
Bản mẫu dữ liệu GIẢ ở `http://127.0.0.1:8180` (16 hồ sơ nhân sự giả, 4 lượt tiếp dân, 3 đơn thư,
4 hồ sơ GPMB, 2 dự án đầu tư, 16 dòng lương). Tài khoản `data-demo/TAI-KHOAN-MAU.txt`.
**TUYỆT ĐỐI KHÔNG gọi cổng 8080 / 8081** — đó là hệ thống THẬT, chứa hồ sơ cán bộ và người dân thật.
Phải thử bằng ít nhất 3 vai để chắc việc che vẫn đúng: người có quyền đầy đủ (`tccb.mau`),
người không có quyền nhạy cảm (`cv1.hcth`), và chính chủ tự xem hồ sơ mình.

## Xong thì
`cd platform-rust/web && npm run build` phải sạch.
Commit tiếng Việt không dấu, `git push -u origin fe/pii`. KHÔNG merge vào `main`.
Đổi trạng thái các dòng đã làm trong 5 tệp `docs/giao-dien/*.md` thành **Có**.
Báo cáo phải nêu riêng: đã kiểm việc che dữ liệu ra sao, với vai nào.
