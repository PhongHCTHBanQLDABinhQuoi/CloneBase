# Còn nợ Node bao nhiêu — đếm trên chính bộ định tuyến Rust

*Đo ngày 30/12/2026 trên `main`. Đo bằng cách đọc mã, không chạy máy chủ.*

Câu hỏi "đã hoàn chỉnh chưa" chỉ trả lời được bằng con số này: **còn bao nhiêu tuyến vẫn đi
xuống Node**. Dưới đây là toàn bộ, không làm tròn.

## ⚠️ Cách đếm — đọc trước, vì rất dễ đếm sai

Có **38 chỗ** nhắc `proxy_handler` trong bộ định tuyến. **Phần lớn KHÔNG phải lỗ hổng.**

`.fallback(proxy_handler)` gắn trên một tuyến **đã khai đủ phương thức ở Rust** thì nó chỉ bắt
những phương thức còn lại — mà thường **không ai gọi**. Ví dụ
`.route("/api/comments/{id}", put(update).delete(remove).fallback(proxy_handler))` xử lý PUT và
DELETE bằng Rust; `fallback` chỉ đỡ PATCH, thứ không tồn tại.

Nên **đếm theo phương thức, đừng đếm theo tên tuyến.** Tìm tên tuyến rồi kết luận là cách
tôi đã đọc nhầm một lần trong ngày: thấy tên tuyến có trong mã Rust nên tưởng đã chuyển xong,
trong khi phương thức ghi khai thẳng `proxy_handler`.

> **Cập nhật 31/12/2026** (nhánh `nen/duong-ghi-1`): `PUT /api/admin/settings` và `PUT /api/admin/mail`
> đã ghi ở Rust, báo Node bỏ đệm bằng sự kiện nội bộ `core.settings.changed`. Còn **11** chỗ cố ý.

## Lỗ hổng thật — 11 chỗ cố ý để lại

### Ghi thẳng về Node (`put(proxy_handler)`) — 3

| Tuyến | Tệp |
|---|---|
| `PUT /api/assets/settings` | `assets_http.rs:1680` |
| `PUT /api/esign/settings` | `esign.rs:1501` |
| `PUT /api/tables/settings` | `tables_http.rs:32` |

Cả ba đều là **cấu hình riêng của phân hệ**. Nhận diện đơn vị và SMTP đã ghi được bằng Rust thuần.

### Cả tuyến về Node (`any(proxy_handler)`) — 7

| Tuyến | Tệp |
|---|---|
| `/api/admin/webhooks/process` | `admin/platform.rs:27` |
| `/api/admin/webhooks/deliveries/{id}/resend` | `admin/platform.rs:28` |
| `/api/admin/webhooks/{id}/test` | `admin/platform.rs:31` |
| `/api/admin/mail/test` | `admin/platform.rs:34` |
| `/api/admin/backups/{name}/restore` | `admin/platform.rs:39` |
| `/api/esign/{id}/number` | `esign.rs:1540` |
| **`/api/admin/{*rest}`** | `admin.rs:612` |

Dòng cuối là **cái lưới**: mọi tuyến dưới `/api/admin/` chưa khai ở Rust đều rơi về Node mà không
báo gì. Không đếm được bằng cách đọc mã — phải đối chiếu với danh sách tuyến của Node.

### Ghi bằng POST về Node — 1

`POST /api/workflow/templates/{id}/print-templates` — `workflow.rs:489`.

## Lỗ hổng do chỉ khai `get` — đường ghi rơi xuống Node

`core_directory.rs:29–31`: `/api/directory/users`, `/api/directory/departments`,
`/api/directory/positions` **chỉ khai `get`**. Mọi POST/PUT/DELETE rơi về Node.

## Một chỗ ngược lại — và nó phá luật tôi vừa ghi

`admin.rs:586`: `.route("/api/admin/departments", post(dept_create).fallback(proxy_handler))`
— chỉ khai **`post`**. Nghĩa là **GET lại rơi xuống Node**, còn ghi thì đã ở Rust.

Điều này **ngược hẳn** với luật "đọc đã sang Rust, ghi thì phần lớn chưa" mà chính tôi ghi ở
`docs/giao-dien/DUONG-DI-CO-QUAN-MOI.md` §4 cùng ngày. Luật đó đúng với phần lớn, **không đúng với
tất cả**. Ghi lại đây để không ai dựa vào nó mà bỏ qua phép đo.

## `main.rs:560` — lưới cuối cùng

`.fallback(proxy::proxy_handler)` bắt **mọi thứ** không khai ở Rust. Đây là cốt lõi của lối
strangler-fig nên nó phải có — nhưng nó cũng có nghĩa là **không thể biết còn nợ bao nhiêu chỉ
bằng cách đọc mã Rust**. Muốn biết đủ thì phải đối chiếu với danh sách tuyến của Node
(`kiem-tuyen-gateway.mjs`), và việc đó cần máy chủ chạy.

## Kết luận dùng được

- **11 chỗ cố ý** + **3 tuyến danh bạ** ghi về Node = phần đếm được.
- **2 cái lưới** (`/api/admin/{*rest}` và `main.rs:560`) = phần chưa đếm được.
- Trong 11 chỗ, **3 chỗ cấu hình** phân hệ còn lại. Kế hoạch gỡ đã có ở
  `docs/giao-dien/KE-HOACH-CHUYEN-DUONG-GHI.md`.
