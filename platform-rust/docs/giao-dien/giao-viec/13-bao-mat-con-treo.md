# NHIỆM VỤ 13 — Vá 5 điểm bảo mật còn treo

Kho `D:\code banqlda\CloneBase`.

    git -C "D:\code banqlda\CloneBase" worktree add -b fix/bao-mat-treo "D:\code banqlda\CloneBase-bm" main

Năm mục dưới đây do một đợt rà bảo mật tìm ra, được đánh giá "không chặn việc hợp nhất" nên để lại.
**Tự xác minh lại từng mục trong mã trước khi sửa** — số dòng có thể đã trôi.

## 1. Quyền xóa tệp đính kèm và bình luận tính ở TRÌNH DUYỆT
`src/components/shared/AttachmentsPanel.vue` và `CommentsPanel.vue` tự suy ra "ai được xóa" bằng cách so
người đăng với người đang đăng nhập, thay vì đọc cờ máy chủ. Hai hệ quả: nút xóa hiện cho người không có quyền
(bấm vào thì 403, trông như hỏng), và nút xóa **bị giấu** với người có quyền.
Việc: kiểm xem máy chủ có trả cờ `can_delete` cho tệp/bình luận chưa (`crates/platform-web/src/files*.rs`,
`comments*.rs`, `server/core/files.js`). **Có** thì dùng cờ đó. **Chưa có** thì ghi `docs/giao-dien/THIEU-API.md`
và nêu trong báo cáo — **đừng bịa cờ, cũng đừng nới để ai cũng xóa được**.
Nhớ: tệp đang trình ký bị khóa xóa **kể cả quản trị** — đừng làm hở chỗ này.

## 2. `citizen` mở liên kết ngoài không kiểm lược đồ
`src/views/citizen/SettingsTab.vue` gắn thẳng `:href="meta.lookup_url"`. Giá trị này đến từ cấu hình, nhưng nếu
ai đó đặt được `javascript:…` thì thành lỗ thực thi mã trên trang có dữ liệu công dân.
Việc: chỉ cho `http:` và `https:`, thêm `rel="noopener noreferrer"`, giá trị khác thì không dựng thẻ liên kết.

## 3. `assets` in tem QR nhúng ảnh từ địa chỉ ngoài
`src/views/assets/assetsShared.js` dựng `<img src="${a.qr}">` trong cửa sổ in. Nếu `qr` là địa chỉ ngoài thì
mỗi lần in là một lần gọi ra ngoài kèm dấu vết. Việc: chỉ chấp nhận ảnh cùng nguồn hoặc `data:image/`.

## 4. Trang chủ `/` nạp 4 thư viện từ CDN bên ngoài
`platform-rust/landing.html` nạp GSAP, ScrollTrigger, Lenis, Three.js từ `cdn.jsdelivr.net`, và CSP của ba trang
nhúng sẵn vẫn phải mở `cdn.jsdelivr.net` vì thế. Trang này không có dữ liệu người dùng nên rủi ro thấp, nhưng
trong mạng nội bộ tách biệt thì mất hiệu ứng.
Việc: tải 4 tệp đó về phục vụ tại chỗ, rồi **bỏ `cdn.jsdelivr.net` khỏi `CSP_EMBEDDED_PAGE`** trong
`crates/platform-web/src/main.rs` và thêm một `assert` trong `csp_tests` để không ai mở lại.
Kiểm giấy phép từng thư viện trước khi gộp vào kho, ghi rõ trong báo cáo.

## 5. Tài khoản khách vẫn thấy đủ menu
`GET /api/auth/me` bản Rust không trả danh sách phân hệ được dùng, cũng không trả `is_guest`/`allowed_modules`.
**Mục này trùng với Nhiệm vụ 9 mục 1** — nếu nhánh đó đã làm thì bỏ qua, chỉ kiểm lại và ghi vào báo cáo.

## Luật
- Không nới quyền ở bất kỳ mục nào. Mục 1 và 5 là **siết**, không phải mở.
- Kiểm quyền 2 lớp ở máy chủ; admin `*` không vượt quyền thực thể đã đăng ký.
- KHÔNG chạm `.env`, `data/`, `data-demo/`. KHÔNG gọi cổng 8080/8081.
- Đụng `crates/**` (mục 4, 5) thì phải: `build.ps1 check -p platform-web --tests` sạch và
  `build.ps1 test -p platform-core -p platform-web` = **23 + 286 đạt**.
- Đụng `platform-rust/web/**` thì `npm run build` sạch. Phối hợp: các gói khác đang sửa nhiều màn hình —
  bạn chỉ chạm đúng 4 tệp nêu trên, đừng lan ra.

`git push -u origin fix/bao-mat-treo`. KHÔNG merge `main`.
