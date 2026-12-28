# KQ w2 — Danh bạ, ảnh đại diện, hrm/meta (28/12/2026)

**Trạng thái: CHƯA QUA GATE. Mã Rust mới chưa biên dịch được lần nào — không bật `PORTED_CORE=directory`, không gộp.**

## Đã làm
| Việc | Trạng thái |
|---|---|
| `GET /api/directory/{users,departments,positions}` | Viết xong ở `core_directory.rs`, mount sau cờ `directory`. **Chưa biên dịch.** Yêu cầu mang mã API (Bearer) chuyển sang Node. |
| `GET /api/avatars/{id}` | Đã có sẵn ở `account.rs`, **luôn bật**, nên nhóm cờ `avatars` không điều khiển gì. Không sửa mã. |
| `GET /api/hrm/meta` | Đã có sẵn ở `hrm.rs`. FE dùng được `can_manage`, `can_view_all`, `can_review`. Đã xóa dòng tương ứng trong `THIEU-API.md`. |
| Ca hợp đồng | `tests/contract/core/directory-test.mjs` (thêm vào `suite.json`). |
| Request đối chiếu | `scripts/ra/inputs/core-directory.jsonl`, `core-avatars.jsonl`. |

## GATE
| Bước | Kết quả |
|---|---|
| (a) `ra-check.ps1 core-directory`, `core-avatars` | **Chưa chạy** (chưa có exe) |
| (b) `tests/contract/core` vào Node | 211 đạt, 0 lỗi |
| (b) `tests/contract/core` vào cổng Rust | **Chưa chạy** |
| (c) `build.ps1 test` | **Chưa chạy** |

Dựng hỏng do thiếu RAM: nhiều phiên cùng biên dịch `platform-web` (mỗi `rustc` khoảng 2–3 GB, máy 15,5 GB).
Lần đầu thoát mã 101, không giữ được dòng lỗi nên **chưa loại trừ lỗi biên dịch**; hai lần sau bị dừng vì cạn RAM.

## Lệch so với Node (đọc mã, chưa đo)
- Cổng Rust ghi đè `Cache-Control` của mọi `/api/*` thành `no-store` và CSP thành bản chung (`main.rs`,
  `security_headers`, có từ trước). Node trả ảnh đại diện với `private, max-age=86400` và CSP `sandbox`.
  `ra-check core-avatars` có thể báo lệch ở đây. Gói này không được sửa phần đó của `main.rs`.
- `/api/avatars/5abc`: Node đọc thành 5, Rust trả 404.

## Cách chạy GATE cho nhóm lõi
Chạy trong gốc worktree.
```powershell
node tests/contract/run.mjs core          # chuẩn Node: đã chạy, 211 đạt
# Các lệnh dưới CHƯA chạy được ở phiên này:
.\platform-rust\build.ps1 build -p platform-web
$env:RA_EXE = "$PWD\platform-rust\target\debug\platform-web.exe"
powershell -NoProfile -ExecutionPolicy Bypass -File platform-rust\scripts\ra\ra-check.ps1 core-directory
```
- `build-rust.ps1` (của ra-check) nay tự đặt `PORTED_CORE` đủ mọi nhóm, w3–w7 không phải sửa.
- Thiếu RAM: đặt `CARGO_BUILD_JOBS=1`, chờ phiên khác biên dịch xong rồi mới dựng.

## Cho phiên khác
`core_directory::guest_scope` (`pub(crate)`) là bản Rust của `rbac.guestScopeIds`; w6 dùng lại được sau khi gộp.

## Cần HCTH quyết
Có cho sửa `security_headers` để giữ `Cache-Control`/CSP do handler đặt cho tệp nhị phân không?

---

## Bổ sung: GATE đã chạy thật (phiên điều phối, 28/12/2026 16:35)

Phiên w2 không chạy được GATE vì cạn RAM, nên **chưa loại trừ được lỗi biên dịch**. Phiên điều phối đã
chạy lại trên nhánh `core/w2-kiem` (= `core/w2` + `origin/main`, **không đụng `core/w2`**):

| Phép kiểm | Kết quả |
|---|---|
| `cargo build -p platform-web` | **Dựng sạch**, 0 lỗi, 5 phút 14 (63 cảnh báo, hơn `main` đúng 1 — do tệp mới `core_directory.rs`) |
| `tests/contract core` qua cổng Rust, `PORTED_CORE=directory` | **192 đạt, 0 lỗi** (158 ca `api-test` + 34 ca `directory-test`) |

Môi trường: cổng 8381/8382, CSDL tạm có gieo dữ liệu mẫu, `INTERNAL_EVENT_SECRET` đặt riêng cho lượt chạy.
**Không dùng cổng 8080/8081 và không đụng `data/` thật.**

Câu w2 hỏi HCTH ("có cho sửa `security_headers` để giữ `Cache-Control`/CSP do handler đặt không?") đã được
trả lời bằng commit `0f08e76` trên `main`: handler thắng, vì Node đặt hai header đó làm mặc định **trước**
handler rồi handler ghi đè, còn Rust đặt ở layer ngoài cùng nên chạy **sau** và `insert` xóa mất.

**Còn dở:** w2 mới port nhóm `directory`; tuyến `GET /api/avatars/{id}` **chưa port**, vẫn do Node phục vụ.
Vì cờ tách theo từng nhóm nên bật `PORTED_CORE=directory` là an toàn, `avatars` cứ để Node.
