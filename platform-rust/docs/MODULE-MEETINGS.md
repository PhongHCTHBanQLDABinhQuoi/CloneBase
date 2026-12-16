# Meetings (Lịch họp) — WAVE 8.3

## Đã native
- Lõi: danh mục, phòng họp, trùng lịch, danh sách/lịch tuần, tạo/sửa/hủy/xóa, phản hồi, điểm danh, biên bản, kết luận, giao việc (`meetings.rs`).
- Chuỗi họp lặp: `/series*` (xem trước, tạo, chi tiết, sửa, tạm dừng/tiếp tục/kết thúc, lịch cố định, sinh lịch tay), "lần này và các lần sau" (`meetings/series_api.rs`).
- Chương trình, chuẩn bị, ghi chú, biểu quyết, quy trình kết luận, khách mời (`meetings/ext.rs`).
- Thống kê (+xlsx), danh sách/xóa mẫu, dữ liệu in, xuất biểu quyết, gửi thông báo kết luận (`meetings/extra.rs`).

## Còn ở Node
- `POST /templates`, `GET /{id}/docx`: cần crate zip.
- `POST /{id}/guests/send`, `conclusion/send` khi `email_guests`: cần SMTP.
- Tác vụ định kỳ `meetings.remind`, `meetings.series_generate` vẫn chạy ở bộ lập lịch Node (cùng CSDL).

## VIỆC CỦA NỀN (main.rs) — bắt buộc để 3 đường dẫn gốc chạy native
Thay 3 dòng proxy `/api/meetings/{series,stats,templates}` bằng:
```rust
            .merge(meetings::routes_with::<AppState>(meetings_svc.clone()))
            .merge(meetings::root_routes(meetings_svc.clone()));
```
(dòng đầu thay cho `.merge(meetings::routes_with::<AppState>(meetings_svc))`). Chưa sửa thì gateway vẫn chạy
bình thường: 3 đường dẫn đó đi Node, các tuyến con đã native.

## Kết quả kiểm (đã áp tạm đoạn main.rs trên, không commit)
- rust-anything 29/29; `kiem-tuyen-gateway.mjs meetings`: Node 66 / Rust 64 / xuống Node 2, nuốt nhầm 0, 405 0.
- `cargo test meetings` 20/20.
- Không áp đoạn main.rs: harness đạt 14/29 (harness tắt proxy nên 3 đường dẫn gốc trả 502 và kéo theo các case sau).

## Lỗi harness (Nền sở hữu `scripts/ra/ra-check.ps1`)
`Get-Content` không khai `-Encoding UTF8` (đọc inputs và các tệp .toml) ⇒ tiếng Việt trong body bị mã hoá
hai lần. Tạm tránh: `inputs/meetings.jsonl` viết body thuần ASCII (`\uXXXX`).
`meetings-inputs.jsonl` sinh ra chứa token và chưa được .gitignore — không commit.
