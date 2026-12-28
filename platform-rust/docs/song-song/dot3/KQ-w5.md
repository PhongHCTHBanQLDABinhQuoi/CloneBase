# KQ-w5 — Hồ sơ cá nhân (nhóm `me`), 28/12/2026

## Hiện trạng khác với đề bài
Cả 6 tuyến **đã được Rust phục vụ từ trước** (`account.rs`, gói 08; `main.rs` merge `account::routes()`
không qua cờ, `main` cũng vậy). Phần B/F của `CON-ROI-XUONG-NODE.md` đã lạc hậu ở điểm này.

- **Không bọc sau `PORTED_CORE=me`**: cờ mặc định rỗng sẽ đẩy tuyến đang chạy Rust ngược về Node.
  `main.rs` và `config.rs` không sửa. Ghi `me` vào `PORTED_CORE` hiện không có tác dụng.
- Hệ quả: các sửa dưới đây **có hiệu lực ngay khi gộp và dựng lại**, không có công tắc tắt
  (muốn lùi thì revert commit).
- `account.rs` cũng đã có `/api/avatars/{id}`, 2FA, phiên, ảnh: phiên điều phối nên báo w2 (nhóm `avatars`).

## Đã đối chiếu và sửa theo Node
| Tuyến | Trước đây lệch | Nay |
|---|---|---|
| `PUT /api/me/profile` | gửi `""` thì lưu NULL | lưu `""` như Node (ngày sinh rỗng vẫn NULL) |
| | số/boolean cho trường chữ → 400; lỗi kiểu không có `details` | ép chuỗi như Node; có `details` |
| | `hide_*` không hiểu `"on"`; `null` biến thành **công khai** | hiểu `"on"`; `null`/`""` → 400, không ghi |
| | không có trường hợp lệ thì không ghi `updated_at`/nhật ký | luôn ghi như Node |
| | kiểm khoảng ngày sinh trước khóa | khóa (403) trước, khoảng ngày (400) sau |
| | cấu hình khóa chỉ nhận `true`/`1` | đúng/sai như JavaScript |
| hai tuyến PUT | thiếu CSRF + chưa đăng nhập → 401; thân không phải JSON → 415 | 403 như Node; coi thân là rỗng |
| `GET /api/me/security` | `email` rỗng trả `""` | trả `null` |
| `GET /api/me/login-history` | `size=0` → 1; `size=5abc` → 20 | 20 và 5 như `parseInt` của Node |
| `GET/PUT /api/me/notify-prefs` | nhóm xếp theo thứ tự menu | xếp theo thứ tự phân hệ như Node |
| nhật ký | không có cột `data`; tóm tắt hồ sơ khác | ghi `data`, tóm tắt như Node |
| kiểm email | từ chối vài địa chỉ Node nhận | cùng tập như `EMAIL_RE` |

## Danh sách trắng của `PUT /api/me/profile`
`email`, `phone`, `avatar_color`, `hide_phone`, `hide_email`, `hide_birth_date`, `birth_date`.
Mọi trường khác bị bỏ qua. Danh tính chỉ lấy từ phiên.

## 2FA / phiên
`GET /api/me/security` chỉ đọc `users`, `user_backup_codes`, cấu hình. Không sửa hạ tầng 2FA/phiên/ảnh.

## Còn lệch có chủ ý (cần HCTH quyết)
1. Rust từ chối ngày không có thật và màu không phải `#rrggbb`; Node nhận. Giữ chặt hơn, hay theo Node?
2. Phản hồi 403 CSRF của Rust có thêm `cache-control: no-store` (lớp header chung trong `main.rs`).
3. Mã truy cập API (Bearer): Node trả 403 cho `/api/me/*`, Rust trả 401.
4. Thân JSON hỏng khi chưa đăng nhập: Node 400, Rust 401.
5. Thân `application/x-www-form-urlencoded`: Node đọc, Rust coi là rỗng.

## GATE
| Mục | Kết quả |
|---|---|
| (a) `ra-check.ps1 core-me` | **39/41**. 2 ca lệch: chỉ thêm header `cache-control` (mục 2 ở trên) |
| (b) `tests/contract/core` vào Node | **208 đạt, 0 lỗi** (máy chủ ghi 500 ở `PUT /api/me/profile`: ca `hide_phone: null`) |
| (b) vào cổng Rust (đủ `PORTED_MODULES`, Node phía sau) | **181 đạt, 9 lỗi**. `me-api-test` 27/0, `me-db-test` 6/0; 9 lỗi ở `api-test.mjs` |
| (c) `build.ps1 test` | **427 đạt, 0 lỗi**, 1 bỏ qua |

**(a) và (b) chưa xanh tuyệt đối.** 9 lỗi: xuất `.xlsx` (meetings, delegation, booking, tasks) 4 ca, mã
truy cập API Bearer 5 ca. Không ca nào gọi `/api/me/*`; chưa dựng bản trước khi sửa để chạy đối chứng.

Kiểm "Node đọc ra đúng tùy chọn Rust vừa ghi": đặt `NODE_BASE` khi chạy `--base` (đã chạy, đạt).
