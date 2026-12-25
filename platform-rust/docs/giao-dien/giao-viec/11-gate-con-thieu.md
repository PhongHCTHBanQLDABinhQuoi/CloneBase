# NHIỆM VỤ 11 — Viết bộ GATE đối chiếu Node↔Rust cho 11 phân hệ còn thiếu

Kho `D:\code banqlda\CloneBase`. Việc máy chủ/kiểm thử, **KHÔNG chạm `platform-rust/web/**`**.

    git -C "D:\code banqlda\CloneBase" worktree add -b test/gate-bo-sung "D:\code banqlda\CloneBase-gate" main

## Vì sao
GATE là cổng đối chiếu: ghi lại hành vi bản Node làm chuẩn rồi phát lại trên bản Rust, so từng trường JSON.
Đây là thứ duy nhất bắt được "Rust trả thừa/thiếu một trường so với Node". **11 phân hệ hiện KHÔNG có bộ ca nào**,
nghĩa là chúng chưa từng được đối chiếu lần nào:

`news`, `drive`, `onboarding`, `training`, `recruit`, `delegation`, `automation`, `admin`, `dashboard`, `payroll`, `ipm`

18 phân hệ đã có bộ ca để làm mẫu: xem `platform-rust/scripts/ra/<phân hệ>-inputs.jsonl`
(ví dụ `chat-inputs.jsonl` 89 ca, `meetings-inputs.jsonl` 30 ca).

## Việc
Với mỗi phân hệ: viết `platform-rust/scripts/ra/<phân hệ>-inputs.jsonl` theo đúng định dạng các tệp sẵn có,
phủ các tuyến chính (danh sách, chi tiết, tạo, sửa, xóa, các tuyến phụ, các tuyến báo cáo/xuất), **nhiều vai khác nhau**
để bắt được lệch về cờ quyền. Rồi chạy:
```
powershell -NoProfile -ExecutionPolicy Bypass -Command "Remove-Item -Recurse -Force platform-rust\scripts\ra\seed -ErrorAction SilentlyContinue"
cd platform-rust; $env:RA_EXE = "<đường dẫn>\target\debug\platform-web.exe"; .\scripts\ra\ra-check.ps1 <phân hệ>
```
Đạt là `N/N cases passed`.

## Khi GATE báo lệch — đọc kỹ chỗ này
Lệch KHÔNG phải lúc nào cũng là lỗi Rust. Phân loại rồi mới xử:
- **Rust thừa trường** so với Node → thường vì ai đó thêm cờ cho giao diện mà quên thêm bên Node. Thêm vào Node cho khớp.
- **Rust thiếu trường** → thêm vào Rust.
- **Lệch giá trị ngẫu nhiên** (mã màu, id, dấu thời gian) → KHÔNG phải lệch thật. Bộ ghi tự nhận ra khi chạy Node hai lần;
  nếu không, đánh dấu ký tự đại diện trong tệp ca.
- **Rust CHẶT HƠN Node về quyền** → **ĐỪNG nới Rust cho khớp.** Ghi lại, để người quyết. Đã biết một chỗ:
  `ipm` admin `*` qua được ở Node nhưng không qua ở Rust (`ipm.rs:289`) — đúng lệnh thường trực "admin không vượt quyền".

## Luật bắt buộc
- `platform-rust/scripts/ra/orig-node.ps1` **chốt cứng đường dẫn kho chính** `D:\code banqlda\CloneBase`, nên GATE chạy
  trong worktree sẽ ghi hành vi của bản Node ở KHO CHÍNH, không phải bản trong worktree của bạn. Nhớ điều này khi sửa `server/`.
- Không nới quyền. Không rò dữ liệu cá nhân: `payroll` và `ipm` chạm dữ liệu nhạy cảm — bộ ca **không được chép dữ liệu thật**,
  chỉ dùng dữ liệu do chính bộ ca tạo ra.
- KHÔNG chạm `.env`, `data/`, `data-demo/`. KHÔNG gọi cổng 8080/8081.
- Mốc phải giữ: Rust `build.ps1 test -p platform-core -p platform-web` = **23 + 286 đạt**.

## Giao nộp
`git push -u origin test/gate-bo-sung`, KHÔNG merge `main`.
Báo cáo: mỗi phân hệ — bao nhiêu ca, đạt bao nhiêu, lệch nào tìm được và phân vào loại nào.
