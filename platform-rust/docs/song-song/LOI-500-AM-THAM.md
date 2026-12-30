# Lỗi 500 âm thầm — kiểm kê ngày 30/12/2026

Máy chủ trả 500 (hoặc nuốt lỗi CSDL) mà bộ kiểm vẫn ĐẠT.

## Cách đo

- **Qua Node:** `node tests/contract/run.mjs` — đếm dòng `[error]` trong `*.server.log`.
- **Qua cổng Rust:** `gate-mod.ps1` từng bộ, mỗi bộ một CSDL sạch — đếm `http 5xx:` trong `rust.log` và
  `[error]` trong `node.err.log`. Từ nay `gate-mod.ps1` tự in các dòng này ở cuối mỗi lượt.
- 32 bộ. Lượt Node không chạy được bước nào của `apps` và `tables-quyen` (0 phép); hai bộ này chỉ được đo
  qua cổng Rust.

## Lỗi 500

| Tuyến | Bộ | Số lần | Vì sao bộ kiểm không đỏ | Trạng thái |
|---|---|---|---|---|
| `POST /api/files` (sai tên trường; quá 20 tệp) | `core` | 2 | Phép thử **đòi** 500 ("như Node") | Đã vá Node + Rust → 400 |
| `PUT /api/me/profile` (`hide_phone: null`), bản Node | `core` | 1 | Phép thử nhận mọi mã `>= 400` | Đã vá Node → 400 (Rust vốn đã 400) |

Sau bản vá: **0 dòng 500** ở cả hai lượt quét. "0" chỉ nói về những đường mà bộ kiểm có gọi tới.

## Lỗi bị nuốt, không thành 500 — CHƯA VÁ, chia cho lane sau

Máy chủ ghi `ERROR` nhưng vẫn trả 200 với danh sách rỗng.

| Chỗ | Bộ | Số lần | Hậu quả | Phép thử lẽ ra phải bắt |
|---|---|---|---|---|
| `kpi/evidence.rs` `raw_evidence` — chọn cột `code` của `tasks` (không có cột này) | `kpi` | 1 | Minh chứng "công việc" ở bản Rust luôn rỗng | `kpi`: giao một việc có hạn trong kỳ rồi đòi minh chứng phải chứa nó |
| `kpi/evidence.rs` `raw_evidence` — chọn `r.code` của `to_requests` (không có cột này) | `kpi` | 1 | Minh chứng "nghỉ phép" ở bản Rust luôn rỗng | `kpi`: có đơn nghỉ đã duyệt trong kỳ rồi đòi minh chứng phải chứa nó |

Cả hai đi qua `unwrap_or_default()`. Dòng nhật ký mang tiền tố `meetings:` vì KPI mượn `db_err` của phân hệ họp.

## Thấy thêm khi quét (không phải 500)

- `requests-workflow` chạy thẳng vào Node: 199 đạt, **5 lỗi** ở các bước `any` / `parallel`. Có từ trước bản
  vá này (chạy lại trên mã Node nguyên gốc ra đúng 5 lỗi). Qua cổng Rust bộ này đạt 174/0.
- `rust.log` của bộ `apps` có một dòng `ERROR` "cấu hình ... hỏng": do bộ kiểm cố ý làm hỏng cấu hình.

## Giữ cho cổng không nói dối

- Phép thử lỗi của người gửi phải đòi **đúng mã** (`=== 400`), không viết `>= 400`, không đòi 500.
- `gate-mod.ps1` trước đây thoát mã 0 khi bộ đơn báo LỖI; nay trả đúng mã của bộ kiểm.
- Cổng mới chỉ **báo** 5xx, chưa làm đỏ vì 5xx. Các lượt quét này đã sạch nên có thể bật thành điều kiện đỏ
  ở một lane sau.
