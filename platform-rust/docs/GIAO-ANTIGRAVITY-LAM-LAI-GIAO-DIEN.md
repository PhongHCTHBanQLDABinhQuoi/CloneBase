# LỆNH GIAO ANTIGRAVITY — Làm lại toàn bộ giao diện `/ui` cho ĐỦ CHỨC NĂNG

> HCTH giao ngày 24/12/2026. Thay thế phần "phạm vi" của `GIAO-ANTIGRAVITY-WAVE8-FE.md`; các ràng buộc
> thẩm mỹ/thư viện ở `GIAO-ANTIGRAVITY-UI-DEP.md` và `platform-rust/DESIGN.md` **vẫn giữ nguyên**.

## 0. VÌ SAO PHẢI LÀM LẠI
Máy chủ (Rust + Node nền) đã có đủ API cho 29 phân hệ và đã kiểm khớp. Nhưng giao diện `/ui` hiện chỉ là
**khung**: ở các phân hệ dùng hằng ngày, màn hình mới chỉ đưa ra khoảng 15–40% thao tác mà giao diện cũ của
bản Node (`public/js/modules/<m>.js`) làm được. Người dùng mở ra thấy "thiếu rất nhiều chức năng so với
Base/Lark". Việc của đợt này: **đưa đủ chức năng lên màn hình**, không phải tô lại màu.

## 1. NGUỒN PHẢI ĐỌC (theo thứ tự)
1. `platform-rust/docs/giao-dien/00-TONG-HOP.md` — bảng tổng, thứ tự ưu tiên.
2. `platform-rust/docs/giao-dien/<m>.md` — **bản giao việc của từng phân hệ**: bảng từng chức năng
   (người dùng làm được gì → API nào → `/ui` đã Có / Một phần / Thiếu), danh sách màn hình cần dựng, thứ tự làm.
   Mỗi dòng "Thiếu" hoặc "Một phần" có API là một việc phải làm.
3. `public/js/modules/<m>.js` — giao diện cũ: **chuẩn về chức năng và cách gọi API** (trường nào, tham số nào,
   cờ quyền nào). Chỉ ĐỌC để hiểu; không chép kiểu dáng, không sửa.
4. `platform-rust/DESIGN.md`, `platform-rust/docs/lark/<m>*.md`, `platform-rust/mockups/` — hướng thiết kế đã duyệt.
5. Tuyến API: `platform-rust/crates/platform-web/src/<m>*` (chỉ ĐỌC, tìm `.route(`). Tuyến lõi `/api/files`,
   `/api/comments`, `/api/notifications`, `/api/search`, `/api/directory/*`, `/api/me/*`, `/api/events` do Node
   phục vụ qua cùng cổng — gọi bình thường.

## 2. PHẠM VI ĐƯỢC SỬA
- **Chỉ** `platform-rust/web/**` (mã Vue) và 2 tệp tiến độ: `platform-rust/docs/giao-dien/TIEN-DO.md`,
  `platform-rust/docs/giao-dien/THIEU-API.md`.
- Nhánh **`frontend/vue-ui`**, worktree `D:\code banqlda\CloneBase-lark`. **KHÔNG tự merge vào `main`**
  (phiên Claude Nền kiểm rồi merge).

## 3. ⛔ LẰN RANH (vi phạm là dừng)
1. **KHÔNG** sửa/đụng: `platform-rust/crates/**`, `server/**`, `public/**`, migration `.sql`, logic đăng nhập –
   phân quyền ở máy chủ. **KHÔNG** mở, đọc, chép, commit: `.env`, thư mục `data/`, token, secret, mật khẩu.
2. **CHỈ chạy và thử trên BẢN MẪU** (dữ liệu giả, mục 4). **TUYỆT ĐỐI KHÔNG** gọi `http://…:8080` hay `:8081`
   — đó là hệ thống thật. Không đăng nhập bằng tài khoản thật của bất kỳ ai.
3. Quyền do **máy chủ** quyết. Giao diện chỉ ẩn/hiện nút theo cờ máy chủ trả (`perm.*`, `can_*`, `perms` của
   phiên). Không tự suy diễn quyền, không "mở khoá" bằng mã phía trình duyệt. Máy chủ trả 403/404 thì hiện
   thông báo lịch sự, không thử đường khác.
4. Trường máy chủ đã che (ví dụ `null`, `"***"`, `masked: true`) thì hiển thị đúng là "đã che" — **không** tìm
   API khác để lấy giá trị thật. Không `console.log` dữ liệu trả về; không lưu dữ liệu nghiệp vụ vào
   `localStorage`/`sessionStorage` (chỉ được lưu tuỳ chọn hiển thị: giao diện sáng/tối, cột, bộ lọc).
5. Không đưa dữ liệu giả vào mã (không mảng mẫu cứng trong component). Thiếu API thì ghi vào `THIEU-API.md`
   và để trạng thái "chưa hỗ trợ", **không** bịa số liệu.
6. Chỉ dùng thư viện đang có: `naive-ui`, `lucide-vue-next`, `vue`, `vue-router`, `pinia` (đều MIT). Cần thêm
   gói nào (biểu đồ, kéo thả, soạn thảo…) thì phải là giấy phép MIT/Apache, ghi lý do vào `TIEN-DO.md`.
7. Không sao chép mã, biểu tượng, tên thương hiệu của Base.vn hay Lark. Không emoji làm biểu tượng.

## 4. MÔI TRƯỜNG LÀM VIỆC
```powershell
# (1) đưa nhánh về kịp main — nhánh đang chậm hơn main, không có commit riêng nên fast-forward được
Set-Location "D:\code banqlda\CloneBase-lark"
git fetch origin
git merge --ff-only origin/main
# (2) chạy giao diện ở chế độ phát triển — /api tự trỏ sang BẢN MẪU cổng 8180 (xem vite.config.js)
Set-Location platform-rust\web
npm ci
npm run dev            # mở http://localhost:5173/ui/
```
- **Bản mẫu** (máy chủ + dữ liệu giả) chạy sẵn ở `http://127.0.0.1:8180`. Kiểm: `http://127.0.0.1:8180/health`.
  Nếu không lên, **báo HCTH** chạy lệnh `node platform-rust/scripts/ban-mau.mjs` ở thư mục `D:\code banqlda\CloneBase`
  (đừng tự chạy, đừng đổi cổng sang 8080).
- **Tài khoản mẫu** (toàn tên giả "… Mẫu"): xem `D:\code banqlda\CloneBase\data-demo\TAI-KHOAN-MAU.txt`.
  Mỗi màn phải thử bằng **ít nhất 2 vai**: một nhân viên thường và một người duyệt (trưởng phòng/giám đốc);
  màn quản trị thử thêm bằng tài khoản quản trị.
- Kết thúc mỗi phân hệ: `npm run build` phải sạch (không cảnh báo giấy phép, không lỗi), console trình duyệt
  không lỗi đỏ ngoài 401 trước khi đăng nhập.

## 5. THỨ TỰ LÀM
**Đợt 0 — Nền dùng chung (làm trước, mọi phân hệ dùng lại)**
- `src/api/client.js`: thêm tải tệp (multipart `/api/files`), tải xuống tệp/Excel (blob), huỷ yêu cầu khi rời trang.
- Thành phần chung trong `src/components/`: khối **Bình luận** (`/api/comments`), **Đính kèm tệp** (tải lên, xem,
  xoá theo quyền), **Chọn người / phòng ban** (`/api/directory/*`), **Dòng thời gian duyệt** (các bước, người, ý kiến),
  **Hộp xác nhận** có nhập lý do, **Bảng dữ liệu** có sắp xếp – phân trang – chọn nhiều – xuất, **Bộ lọc** lưu được,
  **Trạng thái trống / lỗi / 403 / đang tải**, **Nhãn trạng thái** thống nhất màu.
- Khung ứng dụng (mục "Khung ứng dụng" trong `giao-dien/admin.md`): chuông **thông báo** (đọc/đánh dấu, thời gian
  thực nếu có), **tìm kiếm toàn cục**, **hồ sơ cá nhân** (đổi mật khẩu, bảo mật 2 lớp, phiên đăng nhập), trang chủ
  tổng hợp (`/api/home/summary`), menu theo quyền, bố cục co giãn cho màn hẹp.

**Đợt 1 — Việc hằng ngày:** `requests` → `tasks` → `docs` → `timeoff`
**Đợt 2 — Trao đổi, lịch:** `chat` → `news` → `meetings` → `booking` → `drive`
**Đợt 3 — Điều hành:** `kpi` → `goals` → `dashboard` → `workflow` → `esign`
**Đợt 4 — Vận hành:** `attendance` → `assets` → `tables` → `automation` → `delegation` → `portal` → `admin`
**Đợt 5 — Nhân sự:** `onboarding` → `training` → `recruit`
**Đợt 6 — Phân hệ có dữ liệu cá nhân (chỉ thử trên bản mẫu, tuân thủ nghiêm mục 3.4):**
`hrm` → `payroll` → `citizen` → `gpmb` → `ipm`

## 6. CÁCH LÀM MỖI PHÂN HỆ
1. Đọc `giao-dien/<m>.md` từ đầu đến cuối; mở `public/js/modules/<m>.js` ở những chỗ chưa rõ payload.
2. Chia mã: `src/views/<m>/` (mỗi màn/tab/ngăn kéo một tệp, không tệp nào quá ~400 dòng), `src/api/<m>.js`
   (mọi lời gọi API của phân hệ), logic dùng lại đặt ở `src/composables/`.
3. Làm lần lượt **mọi dòng "Thiếu"/"Một phần"** trong bảng mục 2 của tài liệu, theo "Thứ tự làm đề nghị" (mục 5 của
   tài liệu đó). Mỗi thao tác ghi: có phản hồi (đang lưu, thành công, lỗi cạnh trường), làm mới dữ liệu sau khi lưu.
4. Mỗi màn có đủ: đang tải (khung xương), trống (có nút hành động chính nếu có quyền), lỗi (nút thử lại),
   không có quyền (403), không tìm thấy (404).
5. Đường dẫn sâu chạy được: `/ui/<m>?tab=…`, `/ui/<m>/<id>` mở đúng chi tiết; F5 và nút lùi không mất ngữ cảnh.
6. Thử trên bản mẫu bằng 2 vai (mục 4). Chụp màn hình sáng + tối cho màn chính.
7. Cập nhật `giao-dien/TIEN-DO.md`: phân hệ, số dòng đã làm / tổng, dòng nào bỏ lại và vì sao. API thiếu hoặc
   trả lỗi → thêm vào `giao-dien/THIEU-API.md` (METHOD đường dẫn, payload đã gửi, mã lỗi) để phiên Nền xử lý.
8. `npm run build` sạch → commit `feat(web/<m>): <tóm tắt>` → `git push origin frontend/vue-ui`.

## 7. TIÊU CHÍ "XONG" MỘT PHÂN HỆ
- Mọi dòng trong bảng mục 2 của `giao-dien/<m>.md` có API đều **làm được trên màn hình** (trừ dòng đã ghi lý do
  trong `TIEN-DO.md`).
- Đủ 5 trạng thái ở mục 6.4; nút hiện/ẩn đúng theo cờ quyền với cả 2 vai đã thử.
- Dùng thành phần chung, không CSS rời mỗi trang một kiểu; sáng/tối đều đọc được; màn ≤ 768px không vỡ, không
  cuộn ngang.
- Bàn phím dùng được (Tab, Enter, Esc đóng hộp thoại), nút chỉ có biểu tượng phải có nhãn.
- `npm run build` sạch, console không lỗi.

## 8. BÁO CÁO
Sau mỗi đợt: cập nhật `TIEN-DO.md`, push nhánh, viết 5–10 dòng tóm tắt (đã làm, bỏ lại, API thiếu) để HCTH
chuyển cho phiên Claude Nền kiểm và merge.
