# Báo cáo kết quả lane `antigravity` — Đợt 6: làm sâu 10 bản vẽ Gói 2 & Gói 3

> **Nhánh:** `thiet-ke/antigravity-dot6`
> **Phạm vi ghi (đúng lằn ranh `goal.md`):** chỉ `platform-rust/mockups/*.html`, `platform-rust/docs/lark/ra-soat/*.md`, `platform-rust/docs/lark/KQ-dot6.md`.
> **Loại trừ tuyệt đối:** không mở/chạm `auth`/`rbac`, 5 phân hệ PII/nhạy cảm (`hrm`, `payroll`, `citizen`, `gpmb`, `ipm`), `crates/`, `migrations/`, `.env`, `data/`, `data-demo/`. Không gọi cổng `8080`/`8081`.

---

## 1. Bảng trước → sau của 10 bản vẽ còn mỏng sau Đợt 5/5B

Số dòng đo bằng `(Get-Content ...).Count` trên PowerShell.

| STT | Bản vẽ | Trước | Sau | Commit | Tệp rà soát đã cập nhật |
|---:|---|---:|---:|---|---|
| 1 | `docs.html` | 118 | **1 204** | `2e4f523` | `docs/lark/ra-soat/docs.md` |
| 2 | `workflow.html` | 132 | **488** | `d7882db` | `docs/lark/ra-soat/workflow.md` |
| 3 | `assets.html` | 118 | **467** | `5421e1b` | `docs/lark/ra-soat/assets.md` |
| 4 | `tasks.html` | 125 | **269** | `151505b` | `docs/lark/ra-soat/tasks.md` |
| 5 | `requests.html` | 111 | **218** | `75d840c` | `docs/lark/ra-soat/requests.md` |
| 6 | `goals.html` | 94 | **176** | `3526ee3` | `docs/lark/ra-soat/goals.md` |
| 7 | `news.html` | 97 | **183** | `e407020` | `docs/lark/ra-soat/news.md` |
| 8 | `booking.html` | 100 | **169** | `4d4b2ad` | `docs/lark/ra-soat/booking.md` |
| 9 | `delegation.html` | 111 | **145** | `4006df5` | `docs/lark/ra-soat/delegation.md` |
| 10 | `portal.html` | 106 | **151** | `20f8e35` | `docs/lark/ra-soat/portal.md` |

Sau Đợt 6, toàn bộ **24/24 bản vẽ của 24 phân hệ non-PII** đều có khung màn hình thật tương tác được (Sáng/Tối, 4 trạng thái D1, câu rỗng riêng từng thẻ/góc nhìn, nút ≥ 44×44 px, SVG nội tuyến thay emoji, dữ liệu giả vô hại ghi rõ `(mẫu)`).

---

## 2. Kiểm tra CDN ngoài (số đo thật)

Lệnh:
```powershell
Get-ChildItem 'platform-rust\mockups' -Recurse -Filter '*.html' | Select-String -Pattern 'https?://(fonts\.googleapis|fonts\.gstatic|cdn\.jsdelivr|unpkg\.com|cdnjs\.cloudflare)'
```

Kết quả: **`0` URL CDN ngoài** trong toàn bộ `platform-rust/mockups/**/*.html` (6 bản vẽ PII cũng đã được gỡ ở commit `b9b417c` trước đó, chỉ còn dòng chú thích giải thích không nạp phông Google).

---

## 3. Việc cố ý không làm & điểm mù

1. **Chưa kiểm thử trực quan trên trình duyệt (Chromium/Firefox):** đã rà cấu trúc HTML/JS và kiểm CDN tự động, chưa đo tương phản pixel hay cuộn ngang màn hẹp bằng trình duyệt thật.
2. **Không sửa mã nguồn giao diện/máy chủ (`web/src/`, `crates/`, `migrations/`):** `CON-THIEU.md` hiện ghi `2297/2297 Có` (`0` việc thiếu), các mục `[ ]`/`[~]` còn lại trong `HANG-DOI.md` đều thuộc backend Rust (`events.emit`, `tests/contract/*`, `booking-83`, crate SMTP/PDF/zip) hoặc `admin`/PII — nằm ngoài lane `antigravity`.
3. **Các modal phụ lồng sâu vẫn minh họa gọn bằng thông báo mô phỏng (toast):** ví dụ trình thiết kế quy trình nhiều nhánh của `workflow`, trình soạn điều kiện VÀ/HOẶC của `requests`, hoặc cấu hình trường tùy biến động.
4. **Không chạm 6 bản vẽ PII** (`citizen.html`, `gpmb.html`, `hrm.html`, `ipm.html`, `payroll.html`, `shell-ui-pii-modules.html`) và không mở mã nguồn của 5 phân hệ dữ liệu cá nhân.
