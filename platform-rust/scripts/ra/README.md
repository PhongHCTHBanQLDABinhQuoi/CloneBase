# Harness rust-anything — đối chiếu Node ↔ Rust (GATE module)

`rust-anything` ghi hành vi bản Node rồi phát lại vào gateway Rust, diff status/header/body.
Dùng làm **GATE** khi hoàn thiện một module (thay/bổ sung cho `tests/contract`).

## Chạy (PowerShell — KHÔNG dùng bash: Git-bash mangle path → rust-anything lỗi os error 183)
```powershell
# (tùy) test binary bạn vừa build vào target riêng:
$env:RA_EXE="D:\code banqlda\clonebase-<m>\target-<m>\debug\platform-web.exe"
powershell -NoProfile -ExecutionPolicy Bypass -File platform-rust\scripts\ra\ra-check.ps1 <module>
```
- Lần đầu tự seed DB sạch (`seed-db.ps1` → `seed/app.db` + `seed/token.txt`, phiên admin).
- Cần `inputs/<module>.jsonl`: mỗi dòng 1 request `{"method","path","headers","body"}`;
  request đã-xác-thực đặt header `"Cookie":"qtdh_sid=__TOKEN__"` (harness thay token thật).
  POST đổi dữ liệu thêm `"X-Requested-With":"qtdh"`. Xem `inputs/tasks.jsonl` làm mẫu.
- Kết quả: `rust/app-cases/replay-report.md` (diff từng case). Đạt = `N/N cases passed`.

## Vì sao khớp mà vẫn cần normalizer/strip
- `timestamps`/`json`/`sid`/`etag` normalizer: giờ, thứ tự khoá, token phiên, ETag đổi mỗi lần.
- Strip `etag` (Express tự sinh hash body) + `set-cookie` (gia hạn phiên trượt): hạ tầng HTTP,
  KHÔNG phải logic module — bỏ khỏi so sánh để GATE đo đúng hành vi module.

## File
- `seed-db.ps1` seed DB + bắt token (Node chạy từ repo chính, cổng ngẫu nhiên)  ·  `orig-node.ps1` chạy Node
  (bản sao DB)  ·  `build-rust.ps1` chạy gateway Rust (bản sao DB, `$env:RA_EXE` chọn binary)  ·
  `ra-check.ps1` điều phối (PowerShell).
- `seed/`, `*-inputs.jsonl` KHÔNG commit (DB + token).
