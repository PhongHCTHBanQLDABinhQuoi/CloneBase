# Bộ kiểm thử ĐẦU-CUỐI xuyên phân hệ (tests/e2e)

## Mục đích
Các bộ hiện có (kiểm thử đơn vị Rust, kiểm thử hợp đồng theo phân hệ, cổng đối chiếu Node↔Rust) **không bộ nào
đi hết MỘT MẠCH nghiệp vụ thật xuyên nhiều phân hệ**. Đợt trước có 3 lỗi chồng nhau trên mạch
"khóa tệp → trình ký" mà mọi bộ vẫn xanh — vì không bộ nào đi hết mạch đó.

Bộ này chạy **qua HTTP** trên **BẢN MẪU RIÊNG** (Node nền + gateway Rust, thư mục `data-demo/`, **cổng riêng
8190** — KHÔNG đụng 8080/8081 hệ thống thật). Mỗi mạch đi hết đường nghiệp vụ bằng **đúng tài khoản theo vai**
(người tạo khác người duyệt), **kiểm cả trạng thái cuối trong CSDL** (`node:sqlite`), và mỗi mạch có **ít nhất
2 ca nghịch** (sai vai + sai thứ tự) **phải bị chặn** — kèm kiểm thông báo lỗi có dễ hiểu không.

## Cách chạy (Windows)
```powershell
# Cần platform-web.exe: tự dò target/ của worktree, hoặc đặt BAN_MAU_EXE trỏ bản dựng sẵn.
node tests/e2e/run.mjs                 # dựng bản mẫu (8190) → gán vai trò → chạy 7 mạch → dọn sạch
node tests/e2e/run.mjs 01 04           # chỉ chạy mạch 01, 04 (lọc theo tên tệp)
node tests/e2e/run.mjs --keep          # giữ bản mẫu + data-demo sau khi chạy (để soi)
node tests/e2e/run.mjs --port 8190     # đổi cổng (Node nền = cổng + 1)
node tests/e2e/run.mjs --base http://127.0.0.1:9000   # chạy vào máy chủ có sẵn (cần E2E_PW, E2E_ADMIN_PW)
```

`run.mjs` tự:
1. Dựng bản mẫu bằng chính `platform-rust/scripts/ban-mau.mjs` (Node nền + gateway Rust trên `data-demo/`) ở
   cổng 8190, rồi gán vai trò + trưởng đơn vị bằng `platform-rust/scripts/ban-mau-nap.mjs vai-tro`.
2. **Kích hoạt** 16 tài khoản giả: đổi mật-khẩu-bắt-buộc-lần-đầu sang một mật khẩu CHUNG tạm thời (sinh ngẫu
   nhiên, không ghi ra tệp nào được commit).
3. Chạy `node --test` lần lượt 7 tệp mạch (tuần tự, để không tranh chấp dữ liệu trên cùng bản mẫu).
4. **Dọn**: tắt toàn bộ tiến trình bản mẫu (`taskkill /T`) và xóa thư mục `data-demo/` (trừ khi `--keep`).

> Yêu cầu chạy:
> - `node_modules/` cho Node nền (dự án đã cài; worktree có thể tạo junction trỏ kho chính).
> - `platform-web.exe` (build: trong `platform-rust` chạy `.\build.ps1 b -p platform-web`; hoặc đặt
>   `BAN_MAU_EXE=<đường dẫn exe>`).
> - `platform-rust/.env` có dòng `PORTED_MODULES=...` (ban-mau.mjs đọc để bật route Rust). Tệp này bị
>   gitignore và KHÔNG chứa secret — chỉ là danh sách 29 phân hệ (xem `scripts/ra/run-lane.ps1`).

## Cấu trúc
```
tests/e2e/
  run.mjs                         runner: dựng bản mẫu → gán vai → chạy node:test → dọn
  lib/e2e.mjs                     client HTTP, actor() theo vai, đọc CSDL, checkBlocked(), PDF/chữ ký giả
  lib/harness.mjs                 vòng đời bản mẫu (ban-mau.mjs + ban-mau-nap.mjs) + kích hoạt tài khoản
  circuits/01-de-xuat-ky-so.test.mjs    Mạch 1
  circuits/02-van-thu.test.mjs          Mạch 2
  circuits/03-cong-viec-kpi.test.mjs    Mạch 3
  circuits/04-nghi-phep.test.mjs        Mạch 4
  circuits/05-quy-trinh.test.mjs        Mạch 5
  circuits/06-cuoc-hop.test.mjs         Mạch 6
  circuits/07-tai-san.test.mjs          Mạch 7
```
Chỉ dùng thư viện sẵn có: `fetch`, `node:test`, `node:sqlite`, `pdf-lib` (đã có trong kho). **Không thêm phụ thuộc.**

## 7 mạch (mỗi mạch: thuận + ≥2 nghịch + kiểm CSDL)
1. **Đề xuất → khóa tệp → trình ký điện tử → duyệt** — chuyên viên tạo đề xuất, đính PDF, trình ký (khóa tệp),
   giám đốc ký, trưởng phòng→giám đốc duyệt. Nghịch: người ngoài ký; ký vượt thứ tự (tuần tự); người tạo tự
   duyệt; **xóa tệp đang trình ký kể cả admin** (phải bị chặn).
2. **Văn thư** — vào sổ VB đến → trình → chỉ đạo → xử lý → soạn VB đi → ký nháy → ký → phát hành. Nghịch:
   người không phải văn thư vào sổ; phát hành khi chưa ký.
3. **Công việc → KPI** — giao việc → nộp → duyệt hoàn thành (chất lượng Đạt) → chuỗi duyệt KPI. Nghịch: người
   làm tự duyệt; duyệt khi chưa nộp.
4. **Nghỉ phép** — nộp đúng luật (trước ≥3 ngày làm việc) → duyệt → hiện trên lịch. Nghịch: người ngoài duyệt;
   tự duyệt; duyệt đơn đã từ chối.
5. **Quy trình → /complete** — tạo phiếu → chuyển tiếp đúng người → bước cuối `/complete`. Nghịch: người không
   xử lý bước chuyển/hoàn tất; `/complete` khi chưa tới bước cuối (hoặc chuyển tiếp phiếu đã xong).
6. **Cuộc họp** — tạo → mời → điểm danh → kết luận (sinh việc) → biên bản. Nghịch: người ngoài ghi kết luận;
   điểm danh khi chưa tới giờ.
7. **Tài sản** — ghi tăng → cấp phát → ký biên bản (người nhận) → kiểm kê → chốt đợt. Nghịch: người ngoài ghi
   tăng; người không phải người nhận xác nhận; xác nhận lại biên bản đã xác nhận.

## Luật (bắt buộc)
- **Ca nghịch là phần giá trị nhất.** Một ca nghịch KHÔNG bị chặn = **lỗ quyền** → để test ĐỎ và ghi vào báo
  cáo; **tuyệt đối KHÔNG sửa test cho xanh**. `checkBlocked()` cũng kiểm **thông báo lỗi dễ hiểu** (không phải
  stack/panic/mã trần).
- Dữ liệu kiểm thử là **dữ liệu GIẢ** do chính nó tạo (điện thoại `0900…`, email `@example.test`, tên "… Mẫu").
  KHÔNG chép dữ liệu thật/PII vào mã kiểm thử.
- KHÔNG gọi cổng 8080/8081; KHÔNG đụng `data/`, `.env`; tự dọn tiến trình + `data-demo/` của mình.
- KHÔNG sửa mã sản phẩm trong khuôn khổ bộ này, trừ khi test phơi ra lỗi THẬT (khi đó sửa và nói rõ).
