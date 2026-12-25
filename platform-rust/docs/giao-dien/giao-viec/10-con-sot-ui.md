# NHIỆM VỤ 10 — Nốt 29 việc giao diện chưa ai nhận

Kho `D:\code banqlda\CloneBase`. Giao diện Vue 3 ở `platform-rust/web`. Máy chủ Rust/Axum: CHỈ ĐỌC.

    git -C "D:\code banqlda\CloneBase" worktree add -b fe/con-sot "D:\code banqlda\CloneBase-consot" main

9 phân hệ nhỏ, không gói nào khác đụng tới. Danh sách việc: các dòng cột `/ui` ghi **Thiếu** / **Một phần**
trong `platform-rust/docs/giao-dien/{training,news,drive,attendance,delegation,onboarding,chat,goals,esign}.md`.
Bản gộp: `docs/giao-dien/CON-THIEU.md`.

| Phân hệ | Việc | Nặng nhất |
|---|---|---|
| `training` | 7 | Trang học bài **không nhúng PDF/video** — chỉ có liên kết tải, nên hỏng hẳn nghiệp vụ "đọc tài liệu rồi xác nhận đã đọc". Video mp4 cần `<video controls preload="metadata">`. |
| `news` | 6 | Nhóm Hỏi – đáp (gắn sao, theo dõi, chủ đề + chuyên gia + điểm thưởng, màn quản lý chủ đề) và Sáng kiến (tiến trình xét, lịch sử, hiệu quả). |
| `drive` | 3 | Xem trước PDF ngay trong ngăn chi tiết, không phải mở tab mới. Dùng `/vendor/pdfjs` đã phục vụ sẵn qua cổng. |
| `attendance` | 3 | Lịch công tháng vẫn là bảng theo dòng chứ không phải **lưới tuần**; bấm một ngày chưa mở hộp chi tiết ngày. |
| `delegation` | 3 | Khối "Hiện tại" đầu trang **thiếu hẳn nút tắt** sang Đề xuất / Đơn nghỉ / Phiếu quy trình đang chờ — thứ người nhận ủy quyền cần nhất. |
| `onboarding` | 3 | Xem `docs/giao-dien/onboarding.md`. Lưu ý nút "Điền biểu mẫu" hỏng là **lỗi máy chủ** (Nhiệm vụ 9), đừng vá ở giao diện. |
| `chat` | 2 | Nút chat nổi góc dưới phải ở mọi trang + cửa sổ chat nhỏ; thông báo nổi khi có tin 1-1 mới. |
| `goals` | 1 | Nút sao chép liên kết mục tiêu ở trang chi tiết. |
| `esign` | 1 | Bước "Cấp số, ngày ban hành" không giao được khi trình ký — **máy chủ chặn** (`esign.rs:990`); kiểm lại, nếu đúng là máy chủ thì ghi `THIEU-API.md`, đừng vá ở giao diện. |

## Bạn KHÔNG sở hữu
`src/router/index.js`, `src/components/print/**`, và mọi tệp của `assets`, `docs`, `tables`, `tasks`,
`workflow`, `admin`, `dashboard`, `portal`, `hrm`, `payroll`, `citizen`, `gpmb`, `ipm` — các gói khác đang sửa.
Riêng nút chat nổi "ở mọi trang" cần gắn vào khung ứng dụng: đặt trong `src/views/chat/` rồi nhúng một dòng
vào `AppShell.vue`, **chỉ một dòng**, không sửa gì khác trong tệp đó.

## Luật bắt buộc
- CHỈ sửa `platform-rust/web/**`. KHÔNG chạm `crates/**`, `server/**`, `public/**`, `.env`, `data/`.
- Trình phát video/PDF: **không tải thư viện từ mạng ngoài**. Dùng thẻ `<video>`/`<iframe>` sẵn có của trình duyệt
  và `/vendor/pdfjs` do chính hệ thống phục vụ. Chính sách bảo mật nội dung đã khóa `'self'` — tải từ ngoài sẽ bị chặn.
- Quyền do máy chủ quyết. Không bịa dữ liệu. Không thêm phụ thuộc. Không `console.log` dữ liệu.

## Thử
Bản mẫu `http://127.0.0.1:8180`, tài khoản `data-demo/TAI-KHOAN-MAU.txt`. **KHÔNG gọi 8080/8081.**
`npm run build` sạch. `git push -u origin fe/con-sot`. KHÔNG merge `main`.
