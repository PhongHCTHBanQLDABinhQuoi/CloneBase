# Kết quả w6 — Tìm kiếm toàn cục + Tổng hợp trang chủ (`search`, `home`)

Trạng thái: **qua GATE, sẵn sàng bật** bằng `PORTED_CORE=search,home`. Mặc định vẫn tắt, chưa merge vào `main`.

## Đã port

| Tuyến | Mã |
|---|---|
| `GET /api/search` | `core_search.rs`, `groups::search` |
| `GET /api/home/summary` | `core_home.rs` |

Phần riêng của từng phân hệ nằm ở `<phân hệ>/overview.rs` (21 phân hệ có tìm kiếm, 28 có khối tổng quan), là module con
nên dùng lại được luật quyền của chính phân hệ đó. Phần chung (thứ tự phân hệ, tài khoản khách) ở `core_overview.rs`.
Phạm vi tìm kiếm giữ đúng như Node, không thêm phân hệ nào.

## GATE (chạy ngày 28/12/2026)

- (a) `ra-check.ps1 core-search`: **47/47**; `core-home`: **4/4** (chỉ có phiên quản trị).
- (a bổ sung) `scripts/doi-chieu-tim-kiem-trang-chu.mjs` — so Node với Rust trên cùng CSDL thử, đăng nhập lần lượt
  nhiều người khác quyền, **lệch 0**:

  | Vòng dữ liệu | Người | Phản hồi giống nhau |
  |---|---|---|
  | 20 bộ hợp đồng | 27 | 3969 |
  | `ipm-gpmb` | 28 | 1204 |
  | `recruit-training` (chạy lại sau khi ép tài khoản khách và ngày vào làm trên dữ liệu thử) | 21 | 1134 |

- (b) `run.mjs core`: vào Node **200/0**; vào cổng Rust (bật `search,home`, `PORTED_MODULES` rỗng) **181/0**
  (ít hơn vì bước `inproc` chỉ chạy với Node). Trong đó 23 ca mới ở `core/search-home-test.mjs`.
- (c) `build.ps1 test -j 1`: **425 đạt, 0 lỗi, 1 bỏ qua**.

Ở vòng 20 bộ hợp đồng chạy chung một máy chủ Node, một số bộ báo lỗi do đụng dữ liệu của nhau; vòng đó chỉ dùng để tạo dữ liệu.

## Chỗ lệch so với Node đã biết (dữ liệu thử ở trên không chạm tới)

Cả ba đều theo luật **sẵn có** của phân hệ đã port, Rust trả ít hơn hoặc bằng Node:

1. Ký điện tử: tìm kiếm dùng đúng điều kiện danh sách của phân hệ `esign` bên Rust, hẹp hơn Node.
2. Đề xuất, Quy trình: tìm kiếm áp cả giới hạn của ủy quyền (theo loại/mẫu).
3. Truy vấn lỗi: ở một số phân hệ, Rust trả số 0 hoặc danh sách rỗng, Node bỏ cả khối của phân hệ đó.

Khác nhỏ: giờ lấy cố định UTC+7 (Node theo giờ máy); tham số dạng `q[x]=` không mô phỏng; trích đoạn khiếu nại KPI
cắt theo ký tự thay vì đơn vị UTF-16.

Ngoài ra `docs/overview.rs` có điều kiện xem văn bản đến theo Node, rộng hơn `DocsService::in_visible` của các tuyến
`docs` bên Rust (không sửa trong gói này).

## Chưa làm

- Chưa đo hiệu năng so với Node.
- Bảng điều hành bên Rust (`dashboard.rs`) vẫn gọi `/api/home/summary` của Node; chưa đổi sang gọi nội bộ.

## Cần HCTH quyết

1. Ba chỗ lệch trên: giữ luật hẹp của Rust (đề nghị) hay nới cho giống Node.
2. Có vài điểm về phạm vi nhìn thấy cần xem lại ở cả hai bản; vì kho công khai nên đã báo trực tiếp, không ghi ở đây.
