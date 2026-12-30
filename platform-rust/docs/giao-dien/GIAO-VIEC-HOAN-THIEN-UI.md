# GIAO VIỆC — hoàn thiện giao diện `/ui` (đợt cuối)

> Lập 25/12/2026. Nguồn số liệu: 27 bảng đối chiếu `platform-rust/docs/giao-dien/<phân hệ>.md`
> và danh sách việc đầy đủ `platform-rust/docs/giao-dien/CON-THIEU.md` (**249 việc**: 200 thiếu hẳn, 49 một phần).
> Giao diện `/ui` hiện phủ khoảng **80%** *(`[ƯỚC — mốc cũ 25/12 trên 27 bảng; xem MAU-THUAN-GIUA-CAC-BAN-DOI-CHIEU.md #1]`)* chức năng bản cũ. Tài liệu này chia nốt 20% còn lại thành các gói giao được.

---

## ⛔ RANH GIỚI — đọc trước khi giao

`CLAUDE.md` §4: **Antigravity gửi dữ liệu về Google.** Vì vậy Antigravity **KHÔNG** được chạm:

| Cấm tuyệt đối | Vì sao |
|---|---|
| `hrm`, `payroll`, `citizen`, `gpmb`, `ipm` (mã + màn hình) | Chứa dữ liệu cá nhân cán bộ và người dân |
| `crates/platform-web/src/auth*.rs`, `rbac*`, mọi chỗ kiểm quyền | Ranh giới bảo mật |
| `.env`, thư mục `data/`, `data-demo/` | Bí mật + dữ liệu thật |
| Cổng **8080 / 8081** | Hệ thống THẬT đang chạy dữ liệu thật |

Antigravity chỉ làm trong `platform-rust/web/**` của **22 phân hệ không PII**, chạy và thử trên **cổng 8180** (bản mẫu dữ liệu giả).
Năm phân hệ PII do phiên chạy tại máy làm — xem Gói H.

---

## Hai gói NỀN phải làm trước (mọi gói sau đều dựa vào)

### Gói A — Lớp IN ẤN theo thể thức văn bản *(việc lớn nhất, 1 người làm xuyên suốt)*
Đây là nhóm thiếu sót **nhiều nhất và nghiệp vụ đau nhất**: bản cũ in được, bản mới thì không. Cơ quan hành chính
phải phát hành giấy, nên thiếu bản in là thiếu sản phẩm cuối.

Cần dựng **một thành phần in dùng chung** (khổ A4, CSS `@media print`, quốc hiệu – tiêu ngữ, tên cơ quan chủ quản +
tên Ban, số/ký hiệu, ngày lập, nơi nhận, ô chữ ký), rồi các phân hệ chỉ truyền nội dung vào.

Phân hệ dùng tới (không PII — giao được): `workflow` (Phiếu xử lý công việc A4), `meetings` (**Lịch công tác tuần A4** —
sản phẩm HCTH phát hành hằng tuần), `kpi` (5 trang in: Mẫu 1A/1B, Phụ lục I quý, danh sách xếp loại năm, Phiếu đánh giá
viên chức, bảng sản phẩm Phụ lục 4), `timeoff` (đơn nghỉ A4), `recruit` (biên bản tổng hợp A4 ngang), `docs` (mục lục
văn bản của hồ sơ, trang ngang 7 cột), `tables`, `assets` (biên bản kiểm kê).

Phân hệ PII dùng chung lớp này nhưng **do người khác làm**: `citizen` (sổ tiếp công dân, sổ đơn thư, lịch tiếp tháng,
báo cáo định kỳ), `hrm` (in hồ sơ), `ipm`, `gpmb` (báo cáo tiến độ).

> Bắt buộc: in ra phải đúng thể thức Nghị định 30/2020/NĐ-CP. Lấy mẫu từ mã cũ `public/js/modules/<phân hệ>.js`
> (các hàm sinh HTML in) — **đừng tự nghĩ ra thể thức**.

### Gói B — Lớp TRẠNG THÁI TRÊN ĐỊA CHỈ
Bản cũ gửi được liên kết tới "đúng màn hình, đúng bộ lọc, đúng trang"; bản mới mất khi F5 và không chia sẻ được.
Dựng một composable dùng chung (đồng bộ bộ lọc ↔ query string, `replace` chứ không `push` để không rác lịch sử),
rồi áp cho: `admin`, `booking` (`kind`+`date`), `dashboard` (`preset/from/to/dept`), `portal` (`view`+`date`),
`tables` (chế độ xem + bộ lọc), `workflow`, `automation` (tab Nhật ký), `assets`.

Kèm theo: sửa các **liên kết sâu còn gãy** — máy chủ gửi thông báo tới `/assets/code/<mã>` (quét tem QR, hiện không có
tuyến này nên quét tem không ra tài sản), `/training/learn/{id}`, `/recruit/plans/{id}`.

---

## Các gói theo phân hệ (giao song song được sau khi có A và B)

| Gói | Phân hệ | Việc | Nội dung chính |
|---|---|---|---|
| **C** | `assets` | 49 | Nhiều nhất về số lượng, phần lớn là "một phần". Quét tem QR không ra tài sản (cần tuyến `/assets/code/:ma`). Trường tùy biến chưa có ở máy chủ. |
| **D** | `docs` | 20 | **Không sửa được văn bản ở cả ba sổ** (đến/đi/nội bộ) — nặng nhất. Thiếu khối Ký điện tử nội bộ, gửi văn bản đã phát hành qua thư, sửa sau ban hành, lịch sử sửa đổi. |
| **E** | `dashboard` | 22 | Mất hẳn **Bảng điều hành tùy biến** (`/dashboard/boards`, `/boards/:id`) dù máy chủ đã có đủ 5 tuyến. |
| **F** | `admin` | 20 | Khung ứng dụng: **Quên mật khẩu / Đặt lại qua email**, màn bắt buộc bật 2FA (hiện `must_setup_2fa` làm người dùng bị 403 toàn hệ thống mà không có lối thoát), hồ sơ cá nhân chỉ xem được, mất thẻ "Nhóm người dùng". |
| **G** | `tasks` | 14 | Thao tác hàng loạt mới 2/6 nhóm; thiếu cả nhóm tùy biến danh sách (chọn cột, nhóm theo, chế độ xem đã lưu) dù hàm đã có sẵn trong `tasksShared.js`. |
| **I** | `workflow` | 11 | **Bảng Kanban theo bước + kéo thả**; dữ liệu biểu mẫu trong chi tiết bị dàn phẳng, không nhóm theo bước. |
| **J** | `portal` | 13 | Lịch mất màu phân biệt 6 nguồn; thiếu nút sang Thông tin cá nhân / Hồ sơ nhân sự; hướng dẫn đăng ký lịch qua URL. |
| **K** | `kpi` | 9 | Chủ yếu là in (Gói A). Thêm: `periods_list` **không kiểm quyền** mà `/ui` hiện tab "Kỳ đánh giá" cho mọi người — cần máy chủ siết. |
| **L** | `tables` | 7 | **Không sửa được dữ liệu ngay trên lưới** (mất inline edit + bấm tiêu đề cột để sắp xếp); nhập liệu hàng loạt phải mở ngăn kéo từng bản ghi. |
| **M** | `training` | 7 | Trang học bài **không nhúng PDF/video** → hỏng nghiệp vụ "đọc tài liệu rồi xác nhận đã đọc". |
| **N** | `meetings` | 7 | Ngoài Lịch tuần A4 (Gói A): ô "Muộn được chấp thuận" khi điểm danh — hiện mọi lượt đến muộn đều bị trừ điểm xếp loại. |
| **O** | `news` | 6 | Nhóm Hỏi – đáp (gắn sao/theo dõi, chủ đề + chuyên gia + điểm thưởng) và Sáng kiến (tiến trình xét, lịch sử). |
| **P** | gộp nhỏ | 15 | `timeoff` nghỉ bù + nhập quỹ phép từ Excel · `chat` nút chat nổi toàn cục · `drive` xem trước PDF trong ngăn · `booking` · `onboarding` · `delegation` · `recruit` · `attendance` (lịch công dạng lưới tuần + hộp chi tiết ngày) · `goals` · `esign`. |

### Gói H — 5 phân hệ PII *(KHÔNG giao Antigravity)*
`hrm` (14) · `citizen` (9) · `payroll` (5) · `ipm` (3) · `gpmb` (2) = **33 việc**.
Nặng nhất: `hrm` mất khối tóm tắt 8 ô đầu hồ sơ và toàn bộ tô cảnh báo hạn (hợp đồng ≤30 ngày, nâng bậc ≤60 ngày) —
đúng phần việc hằng ngày của HC-TH; `citizen` mất toàn bộ bản in sổ sách phải lưu theo quy định.

---

## Việc của MÁY CHỦ (không phải giao diện — giao cho phiên làm Rust)

1. `GET /api/auth/me` **không trả danh sách phân hệ được dùng** (bản Node có `nav`), cũng không trả `is_guest`/`allowed_modules`
   → tài khoản khách vẫn thấy đủ menu, bấm vào mới 403. Đã ghi `THIEU-API.md`.
2. `onboarding`: `GET/POST /api/onboarding/items/{iid}/form` luôn trả 400 "Module Hồ sơ nhân sự chưa sẵn sàng" → nút "Điền biểu mẫu" là nút hỏng.
3. `hrm`: `GET /api/hrm/people/{uid}` trả `leave: null` cố định (chưa nối quỹ phép của `timeoff`); **bàn giao nhân sự** chưa có tuyến Rust nào.
4. `docs`: mạch Tài liệu → Ký điện tử chưa có tuyến.
5. `delegation`: xuất `.xlsx` thật (hiện chỉ có `csv`).
6. `assets`: trường tùy biến cho tài sản.
7. `kpi`: `periods_list` (`kpi.rs:1936`) chưa kiểm quyền; `GET /api/kpi/meta` trả cứng `modules:{tasks:false,…}`.
8. `ipm`: bản Rust **chặt hơn** bản Node — admin `*` không quản được dự án đầu tư. Giữ hay nới: **người quyết**.
9. Chưa có bộ GATE cho `drive` và `ipm`.
10. Viết lại cho đúng: `docs/song-song/doi-chieu-base-*.md` còn ghi nhiều tuyến là "Proxy-Node" trong khi Rust đã native.

---

## Luật áp cho MỌI gói

1. Chỉ sửa trong `platform-rust/web/**`. Không chạm `crates/**`, `server/**`, `public/**`, `.env`, `data/`.
2. **Quyền do máy chủ quyết.** Giao diện chỉ ẩn/hiện theo cờ máy chủ trả; không tự suy diễn quyền ở trình duyệt.
3. Trường bị che vẫn phải che. Không `console.log` dữ liệu. Không để dữ liệu nghiệp vụ trong `localStorage`.
4. **Không bịa dữ liệu.** Thiếu tuyến API thì ghi vào `docs/giao-dien/THIEU-API.md`, không tự chế dữ liệu mẫu.
5. Chỉ dùng thư viện MIT đã có: `vue`, `vue-router`, `pinia`, `naive-ui`, `lucide-vue-next`. Không thêm phụ thuộc.
6. Không sao chép mã hay thương hiệu Base/Lark.
7. Thử trên **cổng 8180** (bản mẫu, dữ liệu giả — tài khoản ở `data-demo/TAI-KHOAN-MAU.txt`). **Tuyệt đối không gọi 8080/8081.**
8. Xong mỗi gói: `cd platform-rust/web && npm run build` phải sạch; thử thật bằng ít nhất 2 vai (nhân viên + trưởng phòng).
9. Mỗi gói một nhánh riêng `fe/<tên gói>`, commit tiếng Việt không dấu, push, **không tự merge vào `main`**.
10. Làm xong dòng nào trong `CON-THIEU.md` thì đổi trạng thái dòng đó trong `docs/giao-dien/<phân hệ>.md` thành **Có**.

## Thứ tự đề nghị
**A** và **B** trước (hai người, song song) → rồi **D, F, C, E** (nặng nhất) → **G, I, L, M** → **J, K, N, O, P** →
**H** (PII, người tại máy) → cuối cùng rà lại toàn bộ bằng `CON-THIEU.md`.
