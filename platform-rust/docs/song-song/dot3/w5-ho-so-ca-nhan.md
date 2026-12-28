# w5 — Hồ sơ cá nhân (nhóm `me`)

> **Đọc `platform-rust/docs/song-song/dot3/00-CHUNG.md` trước.** Mọi luật chung (bảo mật, GATE, không
> chạm cổng 8080/8081, không tự merge, không sửa `config.rs`) nằm ở đó và áp dụng đầy đủ cho gói này.

## Phạm vi: CHỈ 6 tuyến, KHÔNG đụng 2FA / phiên / ảnh

Node có 15 tuyến `/api/me/*`. Gói này chỉ lấy **phần tự chứa**; phần gắn hạ tầng auth để đợt sau
(`CON-ROI-XUONG-NODE.md` Phần F bước 3).

**PHẢI PORT (6 tuyến):**

| # | Tuyến | Node |
|---|---|---|
| 1 | `GET /api/me/privacy` | `server/core/routes.js:182` |
| 2 | `PUT /api/me/profile` | `server/core/routes.js:193` |
| 3 | `GET /api/me/security` | `server/core/routes.js:211` |
| 4 | `GET /api/me/login-history` | `server/core/routes.js:269` |
| 5 | `GET /api/me/notify-prefs` | `server/core/routes.js:301` |
| 6 | `PUT /api/me/notify-prefs` | `server/core/routes.js:308` |

**KHÔNG ĐỤNG (để đợt sau, gắn hạ tầng auth/phiên/ảnh):**
`POST /me/2fa/setup` (214), `/2fa/enable` (222), `/2fa/disable` (228), `/2fa/backup-codes` (237),
`GET /me/sessions` (248), `POST /me/sessions/revoke-others` (256), `DELETE /me/sessions/{prefix}` (261),
`POST /me/avatar` (278), `DELETE /me/avatar` (286).

Nếu một tuyến trong 6 tuyến trên **đụng vào** mã 2FA/phiên (rất dễ: `GET /me/security` thường đọc trạng
thái 2FA và số phiên đang mở) thì **chỉ ĐỌC, không sửa** hạ tầng đó, và ghi rõ trong `KQ-w5.md`.

## Việc 1 — Port 6 tuyến

- `GET /api/me/security` thường trả trạng thái 2FA, lần đổi mật khẩu gần nhất, số phiên. Phải khớp
  **từng trường**; nếu phải đọc bảng phiên thì đọc đúng bảng Node đọc.
- `GET /api/me/login-history`: phân trang + thứ tự + các trường IP/thiết bị. **IP và thiết bị là dữ liệu
  cá nhân** — trả đúng như Node, không thêm trường mới, và không ghi ra log.
- `PUT /api/me/profile`: **chỉ cho sửa đúng những trường Node cho sửa.** Đây là chỗ dễ mở rộng quyền
  nhất: nếu Rust cho sửa thêm một trường (phòng ban, chức vụ, vai trò) là **tự nâng quyền**. Lập danh
  sách trắng tường minh trong mã, ghi danh sách đó vào `KQ-w5.md`.
- `GET/PUT /api/me/notify-prefs`: khớp cấu trúc tùy chọn theo từng phân hệ. Lưu ý hệ thông báo do Node
  đẩy (SSE) — **ghi tùy chọn ở Rust nhưng người đọc tùy chọn là worker Node**, nên cấu trúc lưu trong
  CSDL phải **y hệt**, nếu không Node đọc không ra và người dùng mất thông báo.

## Việc 2 — Kiểm quyền

`/api/me/*` là "của chính mình", nhưng vẫn phải chặn: lấy danh tính **từ phiên**, không bao giờ từ tham số
hay thân yêu cầu. Không có đường nào để người này đọc/ghi hồ sơ người kia qua 6 tuyến này.

## Việc 3 — GATE

`platform-rust/scripts/ra/inputs/core-me.jsonl` + ca trong `tests/contract/core`. **Bắt buộc có ca:**

- chưa đăng nhập → 401 cho cả 6 tuyến;
- `PUT /api/me/profile` gửi kèm trường **ngoài danh sách trắng** (vd phòng ban, vai trò) → phải **bị bỏ
  qua hoặc 400**, và CSDL **không đổi** (kiểm bằng bước `"db": true`);
- `PUT /api/me/notify-prefs` rồi `GET` lại → đọc ra đúng cái vừa ghi, **và** bản Node đọc cũng ra đúng.

## Hết việc thì dừng

Báo xong, đừng tự tìm việc ngoài 3 việc trên. Đặc biệt **đừng** "tiện tay" port luôn 2FA/phiên/ảnh.
