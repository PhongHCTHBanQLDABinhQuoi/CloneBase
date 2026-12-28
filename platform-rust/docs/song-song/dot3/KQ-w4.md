# Kết quả gói w4 — tệp dùng chung `/api/files` (nhóm `files` của `PORTED_CORE`)

Mặc định **tắt**. Bật bằng `PORTED_CORE=files`; không sửa `.env` nào.

## 1. Đã port

| Tuyến | Ghi chú |
|---|---|
| `POST /api/files` | multipart trường `files`, tối đa 20 tệp; ghi thẳng ra đĩa |
| `GET /api/files?entity=&entity_id=` | thêm `can_delete`, `locked_for_signing` |
| `GET /api/files/{id}` | header như Node, `?inline=1` |
| `DELETE /api/files/{id}` | xóa mềm |

Mã: `platform-web/src/core_files.rs` (tuyến), `core_files/rules.rs` (luật theo loại thực thể).

**Cờ mới:**
- `can_delete` (boolean): tính bằng đúng hàm mà `DELETE` dùng (`Rules::delete`).
- `locked_for_signing` (boolean): tệp đang bị khóa để trình ký. Giao diện đã đọc `can_delete`; chưa đọc cờ khóa.

## 2. Ba luật bắt buộc

1. **Thực thể quyết quyền xóa.** Loại khai `canDeleteFile` thì chính luật đó quyết, quản trị `*` không vượt. Loại đã khai
   mà Rust không nhận ra thì từ chối.
2. **Đang trình ký thì khóa**, xét trước mọi quyền, kể cả quản trị. Không đọc được bảng khóa thì coi là đang khóa.
3. **`canViewFile` của hồ sơ giữ bí mật** (đơn thư, lượt tiếp) chạy trong Rust, áp cho cả tải xuống lẫn liệt kê.

`Rules` tự dựng sổ thực thể riêng, **không phụ thuộc `PORTED_MODULES`**: bật `files` mà phân hệ còn ở Node thì luật
vẫn đủ. Kiểm thử `phu_du_moi_loai_node_khai` quét `server/modules/*/index.js`, nên Node khai thêm loại mới là test báo.
`pr_period`, `pr_row` không có trong danh sách vì Node không đăng ký.

## 3. Khác Node, và vì sao

**Giới hạn dung lượng.** Phiếu giao ghi "5MB", thực tế 5 MB chỉ là giới hạn thân JSON. Tệp multipart là
`UPLOAD_MAX_MB` = **50 MB mỗi tệp**; Rust giữ đúng ranh đó.

**Cờ tắt:** tệp đúng 50 MB gửi qua cổng Rust bị **413** vì `proxy.rs` giới hạn 50 MB cho **cả thân** yêu cầu (gồm phần
bao multipart). Gọi thẳng Node thì được. Có từ trước gói này, không sửa; bật cờ thì hết.

| Khác biệt | Lý do |
|---|---|
| Đính kèm/xem theo loại dùng lại `EntityAccess` sẵn có; `rules.rs` ghi đè chỗ bản Rust lệch Node (`task`, `task_cf`, văn bản đi/đến, lưu trữ) | Giữ đúng Node ở tuyến này, không đổi hành vi phân hệ khác (kể cả bình luận) |
| Đặt lịch: người quản lý nhóm cũng xem/đính kèm được | Theo `is_involved` đã có của Rust (đã ghi trong `THIEU-API.md`); quyền xóa theo Node |
| Ứng viên đang chấm ẩn danh, hợp đồng của người đã xóa: chặt hơn Node | Dùng lại luật Rust đã có |
| Không nhận token API (Bearer) | Lớp xác thực Rust chưa hỗ trợ; client dùng token phải để cờ tắt |
| Header `content-security-policy`, `cache-control` thêm ở các trả lời JSON/lỗi | Lớp chung của cổng Rust, mọi phân hệ đều vậy |

Node trả 500 khi sai tên trường tệp hoặc quá 20 tệp: giữ y hệt, ghi ở `THIEU-API.md`. Node không hỗ trợ `Range`.

**Đụng ngoài khối của mình (cần người gộp xem):**
- `main.rs`: ngoài khối `is_core_ported("files")` và dòng `mod`, `security_headers` phải chừa CSP do tuyến tệp tự đặt
  (dấu `KeepCsp`). Trả lời khác không đổi.
- `Cargo.toml`: axum thêm `multipart`; thêm `tokio-util`, `futures-core`.
- Nới hiển thị `pub(crate)` vài hàm ở `assets_*`, `hrm*`, `news`, `onboarding`, `workflow`; `tasks.rs` thêm
  `manages_project`. Không đổi logic.

## 4. GATE — số thật (máy chủ riêng, cổng 8361/8362, CSDL seed tạm)

| Phép kiểm | Kết quả |
|---|---|
| `tests/contract` `core` vào Node | 233 đạt, 0 lỗi |
| `tests/contract` `core` vào Rust, cờ bật | 236 đạt, 0 lỗi (thêm 3 ca cờ) |
| `files-parity.mjs`: Node ↔ Rust, 328 tệp × 23 người (tải, liệt kê, đính kèm, xóa, `can_delete`) | 35606 đạt, **lệch 0** |
| `ra-check core-files` (37 yêu cầu) | 22/37; 15 ca còn lại chỉ lệch 2 header chung và trường `can_delete`; không lệch mã trạng thái |
| `build.ps1 test` | xem mục 5 |

Bốn ca bắt buộc nằm trong `files-test.mjs`, đạt ở cả hai bản:
- Không được xem danh tính thì không tải được tệp đơn tố cáo → 403.
- Quản trị `*` xóa tệp công dân → 403.
- Quản trị xóa tệp đang trình ký → 403.
- 1 MB, 4 MB, 6 MB, 50 MB → 200; 50 MB + 1 byte → 413.

Giới hạn của phép đối chiếu: `hrm_template`, `meeting_template` chỉ thử id không tồn tại; dữ liệu nhiều loại là bản ghi
giả chèn thẳng vào CSDL thử.

## 5. `build.ps1 test`

430 đạt, 0 lỗi, 1 bỏ qua (3 bộ).

Phép đối chiếu Node ↔ Rust chạy trước lần sửa cuối (đọc bỏ phần thân khi từ chối sớm một lượt tải lên, để trình duyệt
nhận được thông báo lỗi thay vì đứt kết nối). Lần sửa đó không đụng luật quyền; bộ `core` đã chạy lại sau khi sửa.

## 6. Cố ý không làm

- Chưa bật cờ ở đâu; chưa gộp vào `main`.
- Không sửa `proxy.rs`, `config.rs`, không sửa luật của phân hệ.
- Không sửa giao diện.

## 7. Hỏi HCTH

1. Có nâng giới hạn thân ở `proxy.rs` để tệp 50 MB đi qua được khi cờ còn tắt không?
2. Có cần token API (Bearer) cho `/api/files` trước khi bật cờ không?
