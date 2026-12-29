# Đối chiếu Mục tiêu (Base Goal) ↔ CloneBase `goals`

Đo 29/12/2026. Hai nguồn, đọc theo thứ tự: **(1)** 24 bài hướng dẫn sử dụng Base Goal
(`references/modules/base-goal.md` của skill `base-assistant`, nguồn help.base.vn) — **(2)** API công
khai `documenter.getpostman.com/view/11329832/TzecE5zg`. Mã CloneBase đọc khai báo đầy đủ
(`CREATE TABLE`, hằng số, danh sách kiểu), **không** đếm bằng grep.

---

## 1. API công khai của Base Goal — 23 endpoint, và nó HỞ RẤT ÍT

Gốc `https://goal.{{domain}}/extapi/v1/`, tất cả **POST**, thân `urlencoded` (riêng `cycle/create` là
`formdata`), xác thực bằng `access_token`.

| Nhóm | Endpoint |
|---|---|
| Cycle (7) | `cycle/get` · `cycle/get.full` · `cycle/list` · `cycle/create` · `cycle/checkins` · `cycle/krs` · `cycle/reviews` |
| Target (8) | `target/get` · `target/get.full` · `target/create/okr.company` · `okr.dept` · `okr.team` · `kpi.company` · `kpi.dept` · `kpi.team` |
| Goal (4) | `goal/get` · `goal/get.full` · `goal/create.okr` · `goal/create.kpi` |
| Key result (2) | `kr/get` · `kr/create` |
| Checkin (2) | `checkin/goal.kpi` · `checkin/kr` |

### GIỚI HẠN CỦA API NÀY — đọc trước khi kết luận bất cứ điều gì về sản phẩm

- **Không có một endpoint sửa hay xóa nào.** Chỉ `get` và `create`.
- **Không liệt kê được mục tiêu.** Không có `target/list` hay `goal/list`; muốn lấy theo lô thì chỉ có
  ba đường gộp theo chu kỳ (`cycle/checkins`, `cycle/krs`, `cycle/reviews`) và `cycle/get.full`.
- **Không có đường check-in cho mục tiêu OKR**: chỉ `checkin/goal.kpi` (mục tiêu KPI) và `checkin/kr`.
- **Không hở** metric, nhóm metric, công thức, phòng ban/bộ phận, team, trường tùy chỉnh, đánh giá
  (ghi), khóa cây, liên kết chéo, phân quyền, nhập/xuất Excel.
- Mọi "Example Response" đều ghi *"No response body"* — **tài liệu không cho biết hình dạng dữ liệu trả
  về**, chỉ cho biết tham số gửi đi.

→ Những gì viết ở mục 2 dưới đây **phần lớn lấy từ tài liệu hướng dẫn sử dụng, không phải từ API**. Đây
chính là bài học của `KET-LUAN-BASE-LA-CAI-KHUON.md`: API mỏng không có nghĩa sản phẩm mỏng.

### Điều API vẫn nói rõ: Base định danh bằng MÃ, không bằng id

`cycle_path=thang-42021-10` · `username=admin` · `dept_code=bophanbanhang` ·
`team_code=php-team-bk` · `metric_code=revenues`. Chỉ `parent_id` và `id` là số.
CloneBase dùng **id số cho mọi thứ**, và `gl_periods` **không có cột `path`/slug** nào
([0012_goals.sql:8](../../crates/platform-core/migrations/0012_goals.sql#L8)). Nếu sau này làm cổng
tương thích thì phải dựng lớp tra mã→id.

---

## 2. Base Goal có gì (nguồn: 24 bài hướng dẫn + API)

### 2.1 Bốn phạm vi mục tiêu + thực thể Team

Bài *"Cách tạo mục tiêu các cấp trong chu kỳ"*: công ty · phòng ban · **team** · cá nhân. API xác nhận
bằng 6 đường `target/create/*` và `team_code`. Bài *"Thiết lập Team (nhóm)"*: team là **thực thể riêng**
có quản lý, **người giám sát**, thành viên, và ba công tắc phân quyền:
cho phép người giám sát tạo/sửa mục tiêu cá nhân · không cho người phụ trách sửa/xóa mục tiêu cá nhân ·
không cho người phụ trách sửa/xóa kết quả then chốt.

Bài *"Cách tạo mục tiêu cho chu kỳ bằng file excel"* ghi luật cây rất chặt:
company chỉ ở level 1, con là dept/team; dept nhiều level, con là goal, cha là company/dept; team nhiều
level, con là goal, cha là company/dept; goal nhiều level, **không có con**, cha là team và **phải cùng
team code với cha**. Thêm hai luật theo metatype: con phải **cùng metatype** với cha; con KPI phải
**cùng metric** với cha.

### 2.2 Hai loại mục tiêu: OKR và KPI (metatype)

Mỗi mục tiêu là OKR *hoặc* KPI. OKR có kết quả then chốt; KPI gắn thẳng một `metric_code` + `target`
(API: `target/create/kpi.*`, `goal/create.kpi`). OKR còn có **cam kết hay kỳ vọng**
(`committed=1: committed, 0: aspirational`).

### 2.3 Metric — bộ chỉ số có mã, công thức, hướng đi, phân loại

Bài *"Cách thiết lập Metric"*: tên · **mã metric** · đơn vị · nhóm metric · liên kết
(Linear / Percent-based linear / Non-linear) · áp dụng kết quả then chốt (Yes/No) · **trọng số toàn
cầu** · định dạng hiển thị · **hướng đi mong đợi (Up/Down)** · trạng thái · và nếu là *metric chính
(KPI)* thì thêm **Leading KPI / Lagging KPI**, tự động thêm khi tạo chu kỳ, chỉ tiêu mặc định.

Bài *"Cách thiết lập công thức metric"*: công thức tính trên biến `$value` (giá trị hiện tại),
`$target` (chỉ tiêu), `$initial` (giá trị đầu), `$name`, `$code`, `$unit`. Ví dụ của chính Base:
`$percent = ($value-$target)*100/$target` để hiện **% vượt trần**. Bài *"Thiết lập Nhóm Metric"*: nhóm
có tên và màu.

Giới hạn (bài *"Các giới hạn trong Goal"*): **1000 metric, 300 nhóm chỉ số**, 400 nhóm (team), 100 quản
lý một nhóm, **500 dòng** khi tạo mục tiêu bằng Excel, xuất Excel 1000 mục tiêu nhóm + 2000 mục tiêu cá
nhân. Số chu kỳ và số mục tiêu: **không giới hạn**.

### 2.4 Chu kỳ

Bài *"Tạo chu kì mới"*: tên · **quản lý chu kỳ** (Cycle Owner) · loại (tháng/quý/năm) · thời gian ·
**metric được chọn cho chu kỳ** · mô tả. API `cycle/create` khớp: `metatype=monthly|quarterly|yearly`,
`year` 2018–2050, `period` T1–T12 hoặc Q1–Q4, `owners` nhiều người, `kpis` = danh sách mã metric làm
chỉ tiêu cấp công ty.

### 2.5 Trường tùy chỉnh — hai chỗ

- *"Thiết lập trường tùy chỉnh cho mục tiêu của từng chu kỳ"*: **8 loại dữ liệu**, cấu hình **theo từng
  chu kỳ**, thêm xong thì hiện ngay trong form tạo và **cập nhật cho mọi mục tiêu đã tạo**.
- *"Thiết lập trường tùy chỉnh cho form đánh giá"*: Văn bản, Số, Số thập phân, Lựa chọn, Ngày/giờ; có
  trường bắt buộc.

Đây lại đúng là "cái khuôn": khách tự dựng trường theo nghiệp vụ của mình.

### 2.6 Check-in

Bài *"Checkin 1 mục tiêu cá nhân"*: giá trị cập nhật · **"Đã hoàn thành việc gì"** (tiêu đề) · mô tả bổ
sung. API `checkin/kr` thêm `date`, `confidence` ∈ **low, average, high, sure** (4 mức) và `workload`
("how long does it take"); `kr/create` cũng có `workload` ("Estimated workload").

Bài *"Checkin mục tiêu tự động bằng webhook"* + *"Checkin tự động từ Workflow về Goal và gửi chatbot"*:
mỗi **metric** có một **webhook endpoint riêng** (Cài đặt → Metric → Chỉnh sửa → Webhook). Dán vào
webhook `jobDone` của một quy trình Workflow rồi đặt transformer `cycle`, `user`, `value`, `name`,
`content` là Workflow tự check-in sang Goal. Metric còn có **webhook checkin đi ra** để bắn tin chúc
mừng vào group chat.

### 2.7 Đánh giá — hai loại

Bài *"Đánh giá mục tiêu"*:
- **Cá nhân tự đánh giá**: chọn mức tự tin (Thấp/Trung bình/Cao/Chắc chắn) + bình luận, **tự đánh giá
  được nhiều lần**.
- **Quản lý đánh giá**: *Chất lượng mục tiêu* (thang bậc) · *Kết quả then chốt ảnh hưởng thế nào* (thanh
  trượt %) · *"Tôi sẽ cho điểm liên quan sau"* · bình luận. Cộng thêm trường tùy chỉnh ở 2.5.

### 2.8 Liên kết chéo, gỡ liên kết, khóa cây

- *"Liên kết chéo mục tiêu"*: `..` → **"Tạo liên kết chéo (ngoài chu kỳ)"** → chọn chu kỳ khác → chọn
  mục tiêu trong chu kỳ đó.
- *"Gỡ liên kết mục tiêu trong Chu kỳ"*: gỡ khỏi **cấp cha gần nhất trong chu kỳ**; mục tiêu rơi xuống
  mục *"Mục tiêu cá nhân/nhóm/phòng ban chưa được liên kết"*. Ghi rõ: **gỡ liên kết trong chu kỳ không
  ảnh hưởng tới liên kết chéo**, và **chưa hỗ trợ gỡ liên kết chéo**. Quyền gỡ: Owner, Admin Goal, quản
  lý chu kỳ, quản lý phòng ban, quản lý/giám sát nhóm, người tạo/người được giao (nếu được phân quyền).
- *"Khóa/Mở khóa cây mục tiêu"*: khóa thì **không** tạo/sửa mục tiêu mọi cấp, **không** tạo/sửa kết quả
  then chốt và **không check-in**, không liên kết chéo vào/ra. Quyền: System Owner, App Admin, Cycle
  Owner.

### 2.9 Phạm vi riêng tư đặt ở ĐƠN VỊ, không chỉ ở mục tiêu

Bài *"Thiết lập Phòng ban/Bộ phận"*: mỗi bộ phận có **OKR target privacy** và **KPI target privacy** ∈
public / internal / restricted. Bài *"Thiết lập Team"*: thêm **OKR goal privacy**, **KPI goal privacy**
và **Goal review privacy** cũng ba mức đó. Tức Base đặt **mặc định riêng tư theo đơn vị**, tách riêng
cho OKR / KPI / đánh giá.

### 2.10 Giao diện trong chu kỳ — 9 màn

Bài *"Giới thiệu giao diện trong chu kì"*: Tổng quan · Cây mục tiêu (sơ đồ) · Thành viên · Bảng điểm
(lọc bộ phận, chế độ xem, sắp xếp, xuất Excel) · Kết quả then chốt (gộp cả chu kỳ) · Check-in (gộp cả
chu kỳ) · Đánh giá · Xếp hạng (điểm mục tiêu × tiến độ × số mục tiêu) · **Báo cáo**.

### 2.11 Excel

Nhập mục tiêu (cột *Phạm vi* company/dept/team/goal, *Loại* KPI/OKR, *Mã chỉ số*, *Chỉ tiêu*, *Mã phòng
ban*, *Mã team*, *Giao cho*, *Người theo dõi*, *Người xem*, thời gian, *OKR cam kết*, *Trọng số*,
*Trạng thái* **active/draft**, *Quyền riêng tư*, *Phòng ban có quyền xem*, *Mô tả*; **phân cấp bằng số
dấu `#`** trước tên) · **cập nhật/ghi đè bằng cách xuất rồi nhập lại** · nhập kết quả then chốt
(`percentage`/`metric`, `workload`, trọng số) · xuất check-in · xuất kết quả then chốt.

---

## 3. CloneBase `goals` có gì

Schema: [0012_goals.sql](../../crates/platform-core/migrations/0012_goals.sql) — 8 bảng, tiền tố `gl_`:
`gl_periods` ([:8](../../crates/platform-core/migrations/0012_goals.sql#L8)) ·
`gl_goals` ([:14](../../crates/platform-core/migrations/0012_goals.sql#L14)) ·
`gl_key_results` ([:26](../../crates/platform-core/migrations/0012_goals.sql#L26)) ·
`gl_kr_tasks` ([:35](../../crates/platform-core/migrations/0012_goals.sql#L35)) ·
`gl_checkins` ([:39](../../crates/platform-core/migrations/0012_goals.sql#L39)) ·
`gl_checkin_values` ([:43](../../crates/platform-core/migrations/0012_goals.sql#L43)) ·
`gl_goal_viewers` ([:52](../../crates/platform-core/migrations/0012_goals.sql#L52)) ·
`gl_goal_reviews` ([:55](../../crates/platform-core/migrations/0012_goals.sql#L55)).
**Chỉ một migration này chạm tiền tố `gl_`** — không có bảng metric, team, trường tùy chỉnh hay liên kết
chéo ở migration nào khác.

Danh mục khai báo tại [goals.rs:549](../../crates/platform-web/src/goals.rs#L549) (`GET /api/goals/meta`):

- **Cấp**: `org` Cấp Ban · `dept` Cấp phòng · `personal` Cá nhân — **ba** cấp
  ([goals.rs:22](../../crates/platform-web/src/goals.rs#L22) `level_rank`).
- **Kiểu KR**: `number` Số lượng · `percent` Phần trăm · `boolean` Hoàn thành có/không; cộng cờ
  `auto_tasks` = tự tính theo công việc liên kết. Danh sách hợp lệ ghi thẳng trong mã:
  `["number", "percent", "boolean"]` ([goals.rs:952](../../crates/platform-web/src/goals.rs#L952),
  [:997](../../crates/platform-web/src/goals.rs#L997)).
- **Mức tự tin**: `on_track` · `at_risk` · `off_track` — **ba** mức
  ([goals.rs:1150](../../crates/platform-web/src/goals.rs#L1150) `parse_confidence`).
- **Nhắc check-in**: `weekly` · `biweekly` · `monthly` · `none`
  ([goals.rs:37](../../crates/platform-web/src/goals.rs#L37) `freq_days`).
- **Trạng thái**: `active` · `done` · `cancelled`.
- **Cách tính tiến độ**: `auto` (KR + mục tiêu con) · `kr` · `children`
  ([goals.rs:357](../../crates/platform-web/src/goals.rs#L357) `goal_progress`).
- **Phạm vi xem**: `public` · `dept` · `private`
  ([ext.rs:137](../../crates/platform-web/src/goals/ext.rs#L137)).
- **Loại kỳ**: `year` · `quarter` · `month`, năm 2000–2100
  ([goals.rs:62](../../crates/platform-web/src/goals.rs#L62) `period_range`).

Tiến độ: `kr_value_progress` ([goals.rs:96](../../crates/platform-web/src/goals.rs#L96)) kẹp 0–100 và
**chạy được cả chỉ tiêu giảm** (start 100 → target 0); `weighted_progress`
([:107](../../crates/platform-web/src/goals.rs#L107)) bình quân gia quyền, tổng trọng số 0 thì về bình
quân thường; `recalc_goal` ([:381](../../crates/platform-web/src/goals.rs#L381)) lan tiến độ lên cây cha
có chống vòng.

Quyền **2 lớp** ([goals.rs:195–265](../../crates/platform-web/src/goals.rs#L195)): `can_create` (theo
cấp) · `can_edit` · `can_checkin` (= `can_edit` ∨ là người phụ trách một KR) · `can_view` (public/dept/
private + `gl_goal_viewers` + `manages`) · `can_review` (**không tự đánh giá mục tiêu mình phụ trách**,
[:262](../../crates/platform-web/src/goals.rs#L262)) · `can_manage_periods` = `goals.manage` ∨ vai trò
`director` ([:492](../../crates/platform-web/src/goals.rs#L492)).
Quyền đăng ký: **một** mã `goals.manage`, không tự gán cho vai trò nào
([:420](../../crates/platform-web/src/goals.rs#L420) `seed_perms`).

Tuyến HTTP ([goals.rs:1478](../../crates/platform-web/src/goals.rs#L1478) `file_routes` +
[:1491](../../crates/platform-web/src/goals.rs#L1491) `routes_with`) — **21 tuyến, có cả sửa và xóa**:
`meta` · `ext/config` GET/PUT · `periods` GET/POST · `periods/{pid}` PUT/DELETE · `periods/{pid}/status`
· `periods/{pid}/lock` · `periods/{pid}/copy` · `goals` GET/POST · `goals/{id}` GET/PUT/DELETE ·
`goals/{id}/krs` · `goals/{id}/checkins` · `goals/{id}/viewers` · `goals/{id}/review` ·
`goals/krs/{kid}` PUT/DELETE · `goals/krs/{kid}/checkins` · `goals/krs/{kid}/tasks` POST ·
`goals/krs/{kid}/tasks/{tid}` DELETE · `goals/scoreboard` · `goals/export` · `goals/import` ·
`goals/import/template`.

Thêm: check-in hộ (`on_behalf_of`,
[0012_goals.sql:51](../../crates/platform-core/migrations/0012_goals.sql#L51)) · mục tiêu con bị ẩn trả
về rút gọn 6 khóa, không lộ nội dung ([goals.rs:1435](../../crates/platform-web/src/goals.rs#L1435)
`hidden_child`) · gỡ căn chỉnh mục tiêu con (`detach_children`, tối đa 200,
[:1441](../../crates/platform-web/src/goals.rs#L1441)) · sao chép khung mục tiêu từ kỳ trước
([copy.rs:1](../../crates/platform-web/src/goals/copy.rs#L1)) · bảng điểm có hệ số tạm tính khi chưa
đánh giá ([ext.rs:133](../../crates/platform-web/src/goals/ext.rs#L133)) · nhập/xuất Excel **một sheet
15 cột** cho cả mục tiêu lẫn KR ([ext.rs:434](../../crates/platform-web/src/goals/ext.rs#L434)
`COLS_GOAL`) · sự kiện A3 `goal.created|updated|deleted`
([goals.rs:535](../../crates/platform-web/src/goals.rs#L535) `emit`).

---

## 4. KHÁC BIỆT THẬT

| # | Khác biệt | Base (bằng chứng) | CloneBase (bằng chứng) |
|---|---|---|---|
| 1 | **Bộ chỉ số (metric) có mã, đơn vị, nhóm, hướng đi, công thức** | Bài *"Cách thiết lập Metric"* + *"Cách thiết lập công thức metric"* (`$value`/`$target`/`$initial`); API `metric_code` ở 5 endpoint; giới hạn 1000 metric / 300 nhóm | **Không có bảng metric nào** — chỉ một migration chạm `gl_` và trong đó không có bảng chỉ số ([0012_goals.sql](../../crates/platform-core/migrations/0012_goals.sql)). Thay bằng 3 kiểu KR cứng + `auto_tasks` ([goals.rs:952](../../crates/platform-web/src/goals.rs#L952)) |
| 2 | **Hai loại mục tiêu OKR / KPI (metatype)**, con phải cùng metatype và cùng metric với cha | `target/create/okr.*` vs `kpi.*`; `goal/create.okr` vs `.kpi`; luật trong bài Excel | Một loại duy nhất. `gl_goals` không có cột metatype ([0012_goals.sql:14](../../crates/platform-core/migrations/0012_goals.sql#L14)); `check_parent` chỉ kiểm cấp, vòng, đã hủy ([goals.rs:298](../../crates/platform-web/src/goals.rs#L298)) |
| 3 | **Thực thể Team** (quản lý, người giám sát, thành viên, 3 công tắc phân quyền, mặc định riêng tư riêng) | Bài *"Thiết lập Team (nhóm)"*; `team_code` ở `okr.team`, `kpi.team`, `goal/create.*` | Không có. Trong `goals.rs`/`goals/*.rs` từ `group` chỉ xuất hiện như biến gom nhóm của bảng điểm ([ext.rs:255](../../crates/platform-web/src/goals/ext.rs#L255)); cấp phòng neo vào `departments` |
| 4 | **Trường tùy chỉnh** cho mục tiêu (theo từng chu kỳ, 8 loại) và cho form đánh giá (5 loại) | Hai bài *"Thiết lập trường tùy chỉnh…"* | Không có bảng/cột nào ([0012_goals.sql](../../crates/platform-core/migrations/0012_goals.sql)). Mục tiêu có đúng các cột nghiệp vụ cơ quan |
| 5 | **Check-in tự động qua webhook của từng metric** (Workflow→Goal, Goal→chat) | Hai bài webhook; transformer `cycle/user/value/name/content` | Không có. `EVENTS` của phân hệ tự động hóa có **20 sự kiện, không sự kiện goal nào**; `ACTIONS` có **6 hành động, không hành động check-in nào** (hằng `const EVENTS` và `const ACTIONS` trong [automation.rs](../../crates/platform-web/src/automation.rs) — phiên khác đang sửa tệp này nên không dẫn số dòng) |
| 6 | **Cá nhân tự đánh giá nhiều lần**, 4 mức tự tin | Bài *"Đánh giá mục tiêu"* phần 1; API `confidence=low,average,high,sure` | Mức tự tin **3 giá trị**, ghi theo từng lần check-in chứ không phải một lần tự đánh giá riêng ([goals.rs:1150](../../crates/platform-web/src/goals.rs#L1150)) |
| 7 | **Đánh giá của quản lý có cấu trúc** (chất lượng mục tiêu + % ảnh hưởng của KR + hoãn chấm + trường tùy chỉnh) | Bài *"Đánh giá mục tiêu"* phần 2 | Một điểm `score` + `comment`, **một bản ghi cho mỗi mục tiêu** (`goal_id INTEGER NOT NULL UNIQUE`, [0012_goals.sql:55](../../crates/platform-core/migrations/0012_goals.sql#L55)); để trống điểm = bỏ đánh giá ([ext.rs:212](../../crates/platform-web/src/goals/ext.rs#L212)) |
| 8 | **Trạng thái nháp (draft)** | API `status: 1: active, 0: draft` ở `okr.company`, `okr.team`, `goal/create.*`; cột *Trạng thái (active, draft)* trong Excel | Chỉ `active` / `done` / `cancelled` ([goals.rs:552](../../crates/platform-web/src/goals.rs#L552); danh sách hợp lệ ở [:1334](../../crates/platform-web/src/goals.rs#L1334)) |
| 9 | **OKR cam kết / kỳ vọng** | `committed=1: committed, 0: aspirational`; cột *OKR cam kết* bắt buộc với mọi mục tiêu OKR | Không có cột tương ứng |
| 10 | **Mặc định riêng tư đặt ở phòng ban và team**, tách OKR / KPI / đánh giá | Bài *"Thiết lập Phòng ban/Bộ phận"* và *"Thiết lập Team"* | Riêng tư chỉ ở **từng mục tiêu** (`visibility` public/dept/private, [0012_goals.sql:19](../../crates/platform-core/migrations/0012_goals.sql#L19)); không có mặc định theo đơn vị, không tách theo loại |
| 11 | **Quản lý chu kỳ (Cycle Owner)** — quyền giới hạn trong chu kỳ mình quản lý | `cycle/create` có `owners`; bài khóa cây và bài gỡ liên kết đều liệt kê *Cycle Owner* / *Quản lý chu kỳ* | Quyền kỳ là **toàn cục**: `can_manage_periods` = `goals.manage` ∨ vai trò `director` ([goals.rs:492](../../crates/platform-web/src/goals.rs#L492)); `gl_periods` không có bảng chủ kỳ |
| 12 | **Khóa cây chặn luôn check-in** | Bài *"Khóa/Mở khóa cây mục tiêu"*: không tạo/sửa **và không check-in** | Khóa **vẫn cho check-in và đánh giá** — thông báo gửi đi ghi thẳng: *"Không thêm, sửa, xóa mục tiêu và kết quả then chốt; tiếp tục check-in tiến độ định kỳ"* ([ext.rs:178](../../crates/platform-web/src/goals/ext.rs#L178)). **Khác biệt có chủ ý**, không phải thiếu sót |
| 13 | **Liên kết chéo là một quan hệ RIÊNG**, tồn tại song song với liên kết trong chu kỳ | Bài *"Liên kết chéo"* + bài *"Gỡ liên kết"*: *"gỡ liên kết trong chu kỳ không ảnh hưởng tới liên kết chéo"*, *"chưa hỗ trợ gỡ liên kết chéo"* | Chỉ **một** quan hệ `parent_id`. Xem mục 5.2: quan hệ đó *bắc qua được* chu kỳ, nhưng không có quan hệ thứ hai |
| 14 | **`workload`** (thời gian ước tính) trên KR và trên check-in | `kr/create`: *"Estimated workload"*; `checkin/kr`: *"how long does it take"*; cột *Thời gian ước tính* trong Excel KR | `gl_key_results` và `gl_checkins` không có cột nào tương ứng ([0012_goals.sql:26](../../crates/platform-core/migrations/0012_goals.sql#L26), [:39](../../crates/platform-core/migrations/0012_goals.sql#L39)) |
| 15 | Tiêu đề bắt buộc cho mỗi lần check-in (*"Đã hoàn thành việc gì"*) | Bài *"Checkin 1 mục tiêu cá nhân"*; API `name` = *"required, what has been done"* | Check-in chỉ có `note` **không bắt buộc** ([0012_goals.sql:40](../../crates/platform-core/migrations/0012_goals.sql#L40)) |
| 16 | Định danh bằng mã (`cycle_path`, `dept_code`, `team_code`, `metric_code`, `username`) | Toàn bộ API | Id số; `gl_periods` không có `path`/slug |
| 17 | **Màn Báo cáo** của chu kỳ | Bài *"Giới thiệu giao diện trong chu kì"* mục 9 | Có bảng điểm + xếp hạng + xuất Excel ([ext.rs:239](../../crates/platform-web/src/goals/ext.rs#L239)), **không có màn báo cáo tổng hợp chu kỳ** riêng |

### CloneBase có mà Base (theo tài liệu) KHÔNG có

| # | Chức năng | Bằng chứng |
|---|---|---|
| A | **KR tự tính theo công việc liên kết** — tiến độ KR = % việc đã xong | `auto_tasks` + `gl_kr_tasks` ([0012_goals.sql:30](../../crates/platform-core/migrations/0012_goals.sql#L30)); `kr_progress` đếm việc `done` trên tổng việc chưa hủy ([goals.rs:336](../../crates/platform-web/src/goals.rs#L336)). Base chỉ có *"Giao việc"* tạo việc sang Wework, KR vẫn là `percentage` hoặc `metric` |
| B | **Nhắc check-in định kỳ theo từng mục tiêu** (tuần / hai tuần / tháng / không nhắc) + cờ đến hạn | `checkin_freq`, `reminded_at` ([0012_goals.sql:20](../../crates/platform-core/migrations/0012_goals.sql#L20)); `next_checkin_due` ([goals.rs:119](../../crates/platform-web/src/goals.rs#L119)) |
| C | **Check-in hộ**, có ghi nhận ai làm thay ai | `on_behalf_of` ([0012_goals.sql:51](../../crates/platform-core/migrations/0012_goals.sql#L51)); nhật ký `goal.checkin_proxy` ([goals.rs:1143](../../crates/platform-web/src/goals.rs#L1143)) |
| D | **Chọn cách tính tiến độ cho từng mục tiêu** (KR + con / chỉ KR / chỉ con) | `progress_mode` ([goals.rs:553](../../crates/platform-web/src/goals.rs#L553), [:357](../../crates/platform-web/src/goals.rs#L357)) |
| E | **Sao chép khung mục tiêu từ kỳ trước**, chỉ chép phần người gọi xem được và tạo được | [copy.rs](../../crates/platform-web/src/goals/copy.rs) |
| F | **Hệ số tạm tính cho mục tiêu chưa được đánh giá** trong bảng điểm | `goals.unreviewed_score` ([ext.rs:150](../../crates/platform-web/src/goals/ext.rs#L150)) |
| G | **Chia sẻ riêng từng mục tiêu cho người cụ thể** | `gl_goal_viewers` ([0012_goals.sql:52](../../crates/platform-core/migrations/0012_goals.sql#L52)); `PUT /api/goals/{id}/viewers` tối đa 200 người ([ext.rs:186](../../crates/platform-web/src/goals/ext.rs#L186)) |
| H | **Che mục tiêu con không được xem nhưng vẫn cho gỡ căn chỉnh** — chống việc cài mục tiêu con trọng số lớn kéo tụt tiến độ mục tiêu cha | `hidden_child` trả đúng 6 khóa ([goals.rs:1435](../../crates/platform-web/src/goals.rs#L1435)); test `detach_hidden_child_restores_parent` ([goals.rs:1630](../../crates/platform-web/src/goals.rs#L1630)) |
| I | **Lỗi "không tìm thấy mục tiêu cha" dùng chung cho cả không tồn tại lẫn không được xem** — không thành máy dò | `PARENT_NOT_FOUND` ([goals.rs:144](../../crates/platform-web/src/goals.rs#L144)); test `parent_must_be_viewable` ([goals.rs:1599](../../crates/platform-web/src/goals.rs#L1599)) |
| J | **Không được tự đánh giá mục tiêu mình phụ trách** (chặn ở backend) | `can_review` trả `false` khi `g.owner_id == u.id` ([goals.rs:262](../../crates/platform-web/src/goals.rs#L262)) |
| K | **Chỉ tiêu giảm** (giá trị đầu lớn hơn đích) tính đúng | `kr_value_progress`, test `kr_progress_rules`: `("number", 100, 0, 40) = 60` ([goals.rs:1531](../../crates/platform-web/src/goals.rs#L1531)) |

---

## 5. Tôi tưởng là thiếu, kiểm lại thì KHÔNG

### 5.1 `target/create/okr.team` — suýt ghi "API Base không cho tạo OKR cấp team"

Lần đọc đầu trang Postman, phần Target hiện đúng bốn đường: `okr.company`, `okr.dept`, rồi thẳng sang
`kpi.company`, `kpi.dept`. Tôi gần như viết "Base hở `kpi.team` mà không hở `okr.team` — bất đối xứng
lạ". Cuộn thêm hai nhịp thì **`target/create/okr.team` hiện ra**, đủ tham số `team_code`, `committed`,
`status`, `weight`, `parent_id`.

**Nguyên nhân y hệt lỗi grep:** trang Postman documenter **dựng từng phần theo lúc cuộn**, nên một lần
`get_page_text` là một **lát cắt**, không phải toàn bộ tài liệu — cũng như số kết quả grep là một lát
cắt, không phải khai báo. Cách chữa: cuộn hết và gom nhiều lần đọc rồi mới đếm.
→ **Quy tắc thứ 5 cho `KET-LUAN-BASE-LA-CAI-KHUON.md`: một lần đọc trang không phải là đã đọc trang.**

### 5.2 Căn chỉnh vào mục tiêu ở chu kỳ khác — tưởng CloneBase chặn, hóa ra không

`goals.md` mục 4 ghi *"Liên kết chéo giữa các mục tiêu (ngoài quan hệ cha–con) — Chưa làm"*, nên tôi
định viết "CloneBase không cho căn chỉnh sang kỳ khác". **Sai.**

Đọc `check_parent` ([goals.rs:298–320](../../crates/platform-web/src/goals.rs#L298)): nó kiểm **quyền
xem cha · chính nó/con cháu (chống vòng) · thứ bậc cấp · cha đã hủy** — và **không có một dòng nào so
`period_id`**. `goal_create` ([:778](../../crates/platform-web/src/goals.rs#L778)) gọi nó rồi chèn thẳng
`parent_id`, cũng không so kỳ. Bằng chứng thứ hai, mạnh hơn: `hidden_child`
([:1435](../../crates/platform-web/src/goals.rs#L1435)) trả `period_name` của **mục tiêu con** — nếu con
luôn cùng kỳ với cha thì trường đó vô nghĩa.

Vậy cái **thiếu thật** không phải "bắc qua chu kỳ", mà là **quan hệ thứ hai**: Base giữ *liên kết trong
chu kỳ* và *liên kết chéo ngoài chu kỳ* là hai thứ khác nhau (gỡ cái này không động cái kia). CloneBase
chỉ có một `parent_id`. Khác biệt thu hẹp từ "không làm được" xuống "làm được nhưng bằng một quan hệ duy
nhất" → đã sửa lại thành dòng 13 ở mục 4.

### 5.3 Nhập kết quả then chốt từ Excel — tưởng chỉ nhập được mục tiêu

Base tách hẳn hai bài: *"tạo mục tiêu bằng file excel"* và *"Nhập kết quả then chốt từ file Excel"*.
CloneBase chỉ có **một** tuyến `POST /api/goals/import`, nên tôi tưởng KR phải nhập tay.

Đọc `COLS_GOAL` ([ext.rs:434](../../crates/platform-web/src/goals/ext.rs#L434)) thì cột B tên **"Loại"**,
và thân hàm `import` rẽ nhánh theo đúng cột đó: `kind_row == "muc tieu"`
([ext.rs:681](../../crates/platform-web/src/goals/ext.rs#L681)) hoặc `kind_row == "kr"`
([ext.rs:722](../../crates/platform-web/src/goals/ext.rs#L722)), KR chỉ cha bằng mã dòng ở cột C. **Mục
tiêu và KR nhập chung một sheet 15 cột.** Có cả bước kiểm tra thử (`dry_run`,
[ext.rs:616](../../crates/platform-web/src/goals/ext.rs#L616)) mà tài liệu Base không nhắc.

### 5.4 Giới hạn 500 dòng Excel — tưởng CloneBase cũng có, hóa ra không có giới hạn nào

Định ghi "cả hai đều chặn ~500 dòng". Đọc `import` thì nó duyệt **toàn bộ** sheet
(`for (i, row) in sheet.iter().enumerate().skip(1)`, [ext.rs:652](../../crates/platform-web/src/goals/ext.rs#L652))
và trong hàm **không có cận trên nào cho số dòng** — các `take(...)` trong tệp là cho việc khác (200
người xem, 300 ký tự tên, 100 mục tiêu trong một vòng lặp khác). Đây là chỗ **nên thêm cận**, không phải
chỗ đã bằng Base.

### 5.5 Nhắc check-in — tưởng do Node làm nên coi như CloneBase không có

Chú thích đầu `goals.rs` ghi *"Nhắc check-in định kỳ vẫn do Node phục vụ (chung CSDL)"*, nên tôi suýt xếp
cả chức năng vào cột thiếu. Nhưng **khai báo và cách tính nằm ở Rust**: `checkin_freq` là cột của
`gl_goals`, `freq_days` ([goals.rs:37](../../crates/platform-web/src/goals.rs#L37)) và
`next_checkin_due` ([:119](../../crates/platform-web/src/goals.rs#L119)) đều có test
([:1549](../../crates/platform-web/src/goals.rs#L1549)). Chỉ **việc chạy nền gửi nhắc** còn ở Node. Đó
là một mục chuyển giao, không phải một chức năng thiếu.

---

## 6. Hai triết lý, không phải ai hơn ai

Đúng như `KET-LUAN-BASE-LA-CAI-KHUON.md`, Goal cho thấy lại y nguyên cái khuôn:

- **Base**: khách tự dựng **bộ chỉ số** (1000 metric, mã, đơn vị, hướng đi, công thức Excel-like trên
  `$value`/`$target`), tự dựng **đơn vị** (phòng ban + team có phân quyền riêng), tự dựng **trường** (8
  loại cho mục tiêu, 5 loại cho form đánh giá), tự nối **luồng dữ liệu** (webhook theo từng metric). Bốn
  phạm vi × hai metatype = 8 đường tạo mục tiêu.
- **CloneBase**: ba cấp đúng tổ chức của Ban (Ban → phòng → cá nhân), KR ba kiểu cứng, và thay vì công
  thức thì có thứ Base không có: **tiến độ tự tính từ công việc liên kết**, **nhắc check-in định kỳ**,
  **check-in hộ**, **che mục tiêu con không được xem**, **không cho tự đánh giá mình**.

Nói gọn: Base bán **khuôn để khách tự đo cái gì cũng được**; CloneBase đã đổ sẵn **đúng cái mà một cơ
quan nhà nước phải đo**, và siết phần Base để mở — quyền xem và đánh giá.

---

## 7. Việc tiếp

- [ ] Thêm cận trên số dòng cho `POST /api/goals/import` (mục 5.4) — hiện không giới hạn.
- [ ] Cân nhắc `workload` trên KR/check-in nếu Ban cần quy đổi công (mục 4 dòng 14).
- [ ] Cân nhắc trạng thái **nháp** cho mục tiêu: dựng cây cả kỳ rồi mới công bố (mục 4 dòng 8).
- [ ] Nếu làm cổng tương thích Base: lớp tra **mã → id** cho kỳ, phòng, người, chỉ số (mục 4 dòng 16).
- [ ] Sự kiện `goal.*` đã `emit` nhưng phân hệ tự động hóa chưa nhận (mục 4 dòng 5) — quyết xem có đưa
      goal vào `EVENTS`/`ACTIONS` không. **Không sửa `automation.rs` ở phiên này.**
- [ ] Đo nốt các phân hệ còn lại theo `API-CONG-KHAI-CUA-BASE.md`: Wework, Inside, Meeting, Timeoff,
      Payroll, Checkin, E-Hiring…
