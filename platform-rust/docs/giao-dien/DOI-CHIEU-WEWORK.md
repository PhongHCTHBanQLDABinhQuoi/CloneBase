# Đối chiếu Công việc (Base Wework) ↔ CloneBase `tasks`

Đo 29/12/2026. Đây là phân hệ **nặng nhất** của Base: 93 bài hướng dẫn, nhiều hơn Workflow (hơn 80),
HRM hay Request. Hai nguồn, đọc theo thứ tự: **(1)** 93 bài hướng dẫn Base Wework
(`references/modules/base-wework.md` của skill `base-assistant`, nguồn help.base.vn) — **(2)** API công khai
`documenter.getpostman.com/view/1345096/SztA68Az`, **đã cuộn hết trang** (quy tắc 5 của phiên đo Goal:
trang Postman documenter dựng từng phần theo lúc cuộn, lần đọc đầu chỉ thấy 28/33 endpoint). Mã CloneBase
đọc khai báo đầy đủ (`CREATE TABLE`, hằng số, `const SCHEMA`, hàm `routes()`), **không** đếm bằng grep.

---

## 1. API công khai của Base Wework — 33 endpoint, và nó HỞ RẤT ÍT so với 93 bài

Gốc `https://wework.{{domain}}/extapi/v3/`, tất cả **POST**, thân `urlencoded`, xác thực bằng
`access_token`. Phiên bản 3.

| Nhóm | Endpoint |
|---|---|
| Project (12) | `project/create` · `project/edit` · `project/get` · `project/get.full` · `project/list` · `project/manager/add.list` · `manager/set.list` · `manager/exchange.single` · `project/member/add.list` · `member/set.list` · `member/exchange.list` · `project/user/remove.list` |
| Task (8) | `task/create` · `task/edit` · `task/get` · `task/project` · `task/status/mark.done` · `task/comments` · `task/logs` · `task/custom.table` |
| Department (7) | `dept/create` · `dept/edit` · `dept/remove` · `dept/get` · `dept/list` · `dept/manager/add` · `dept/manager/remove` |
| Tasklist (2) | `tasklist/get` · `tasklist/create` |
| Topic (2) | `topic/list` · `topic/get` |
| User (2) | `user/tasks` · `user/activities` |

### GIỚI HẠN CỦA API NÀY — đọc trước khi kết luận bất cứ điều gì về sản phẩm

- **Không có một endpoint xóa nào cho công việc, nhóm việc hay dự án.** Chỉ `dept/remove`. Trong khi 93 bài
  có hẳn bốn bài về xóa (xóa công việc, xóa nhóm công việc, xóa dự án/phòng ban, "lỡ tay xóa có khôi phục
  được không").
- **`task/create` không có tham số việc cha.** Nhưng `task/project` lại có `metatype=task|subtask` để *lọc*
  việc con. Tức API đọc được việc con mà **không tạo được** việc con — dù có hẳn hai bài hướng dẫn tạo việc
  con và một bài nhập việc con từ Excel.
- **Không hở**: công việc phụ thuộc, checklist/todo, mốc–mục tiêu dự án, việc lặp lại, dự án mẫu, nhãn
  (chỉ nhận `tags` dạng text lúc tạo việc, không có đường quản lý nhãn), **khai báo** trường tùy chỉnh
  (chỉ *ghi giá trị* qua `custom_{input_key}`), phân quyền, báo cáo, nhập/xuất Excel, sơ đồ Gantt, ủy quyền
  giao việc, tác vụ hàng loạt, trạng thái Thất bại, đánh giá/review trước khi hoàn thành, % hoàn thành,
  kết quả công việc, thời lượng định mức, Reminders.
- **Mọi "Example Response" đều ghi *"No response body"*** — y như Base Goal. Tài liệu cho biết tham số gửi
  đi, **không** cho biết hình dạng dữ liệu trả về.
- Nói gọn: **33 endpoint phủ chưa tới một phần ba số việc mà 93 bài mô tả.** Mọi kết luận ở mục 2 dưới đây
  lấy từ **tài liệu hướng dẫn sử dụng**, không phải từ API. Đây đúng là bài học của
  `KET-LUAN-BASE-LA-CAI-KHUON.md` lặp lại lần thứ ba (sau Office và Goal): API mỏng không có nghĩa sản phẩm
  mỏng.

### Điều API vẫn nói rõ, không cần đoán

1. **Hai loại môi trường làm việc là một trường dữ liệu**: `project/create` có `metatype` = `"project"`
   hoặc `"team"`. Đây không phải hai giao diện, mà là hai kiểu của **cùng một thực thể**.
2. **Dự án có thuộc tính "làm việc với khách"**: `external` = `0: Inhouse, 1: Work with guest`.
3. **Department là thực thể riêng của Wework**, có 7 endpoint và danh sách quản lý riêng (`owners`), không
   phải chỉ là trường phân loại.
4. **Trường tùy chỉnh ghi theo mã trường, không theo id**: `custom_{input_key}`, và kiểu ngày giờ tách làm
   hai tham số `custom_{key}-date` + `custom_{key}-time`.
5. **Trường tùy chỉnh dạng BẢNG có đường đọc riêng**: `task/custom.table` — *"Get info task, its project and
   custom fields table info"*. Xác nhận bằng API thứ mà bài hướng dẫn mô tả rất kỹ (mục 2.6 dưới).
6. **Định danh người bằng `username`** (`@admin`), định danh dự án/việc/dept/tasklist bằng **id số**. Khác
   Base Goal (ở Goal gần như mọi thứ đều có mã chữ).
7. **Thành viên dự án giới hạn 500** (`teams`, `followers`: *"Up to 500 users"*), khớp con số trong bài FAQ
   giới hạn.
8. **Chuyển người giữa hai dự án là một thao tác có tên**: `manager/exchange.single`,
   `member/exchange.list`, kèm cờ `remove_assign` để gỡ luôn việc đang được giao. Đây là phần API của tính
   năng "Tác vụ hàng loạt" (bàn giao khi nhân sự nghỉ/điều chuyển).

---

## 2. Base Wework có gì (nguồn: 93 bài hướng dẫn + API)

### 2.1 Hai môi trường làm việc, mỗi môi trường bốn dạng xem khác nhau

Bài *"Phân biệt Dự án (project) và Phòng ban (team) trong Base Wework"* nói thẳng triết lý: phòng ban là
việc **lặp theo dòng chảy thời gian**, dự án là việc **có đầu–cuối và cột mốc**. Vì vậy hai loại có hai bộ
giao diện khác nhau:

- **Phòng ban (team)**: Stream view (dòng chảy thời gian, việc cập nhật mới nhất lên trên) · Period view
  (theo chu kỳ tuần/tháng, việc hoàn thành ở chu kỳ khác **ẩn đi**) · Board view (Kanban) · Lịch biểu.
- **Dự án (project)**: List view · Board view · **Gantt view** · Lịch biểu.

Chuyển qua lại được: bài *"Chuyển loại dự án / phòng ban"*. Công việc phụ thuộc **chỉ áp dụng cho Dự án**
(bài *"Cách thiết lập Công việc phụ thuộc"*). Đóng/mở nhóm công việc **chỉ hỗ trợ Phòng ban** (bài
*"Cách đóng/mở nhóm công việc"*).

### 2.2 Bốn tầng chứa: Department → Dự án/Phòng ban → Nhóm công việc → Công việc (→ việc con → checklist → todo)

Bài *"Cách tạo mới 1 Department"*: department là **cấp cha** của dự án/phòng ban, có **quản lý riêng**
(`@username`), và *"quản lý toàn bộ các mục tiêu có trong phòng ban/ dự án thuộc department này"*. Chỉ
System owner và App Admin được tạo. Xóa được **chỉ khi** department không còn dự án và mục tiêu nào (bài
*"Cách Chỉnh sửa/ xóa Department"*).

Nhóm công việc (tasklist): thêm, sửa, xóa, **kéo thả sắp xếp vị trí**, **đóng/mở** (bài riêng cho từng
việc). Giới hạn 200 nhóm một dự án.

Việc con: tối đa **100 việc con** trong một việc, hiển thị ra ngoài **10 cấp** (bài FAQ giới hạn). Checklist:
tối đa 100 một việc, mỗi checklist chứa **không giới hạn** Todo; và *"Todo … sẽ không có thời hạn, nếu cần
giao cho 1 cá nhân và có thời hạn, bạn nên tạo công việc con"* — nhưng mẹo trong bài *"Cách thêm checklist"*
lại nói **giao được Todo cho một nhân viên cụ thể**.

### 2.3 Công việc phụ thuộc — bốn quan hệ, hai chế độ, công thức tính lại ngày

Ba bài: *"Cách tạo Công việc phụ thuộc"*, *"Cách thiết lập Công việc phụ thuộc"*, *"Giải thích logic Công
việc phụ thuộc"*. Đây là phần được viết kỹ nhất trong 93 bài.

- **Loại phụ thuộc**: *Chặn* / *Bị chặn bởi* — chỉ là hai góc nhìn của cùng một cạnh.
- **Quan hệ**: FS · FF · SS · SF (bốn, đúng chuẩn quản lý dự án).
- **Thời gian phụ thuộc**: nhập **ngày + giờ** (ô giờ < 24h), và trong Excel nhận cả **số âm**: `1d2h`,
  `-3d6h`.
- **Hai chế độ cấu hình ở dự án**: *Giữ nguyên thời gian phụ thuộc* (đổi ngày việc trước thì việc sau **tự
  dịch**, giữ nguyên khoảng cách) hoặc *Không* (bỏ qua).
- **Công thức** (bài logic): bốn trường hợp, ví dụ FS → `Ngày bắt đầu B mới = Thời hạn A + n`,
  `Thời hạn B mới = (Thời hạn A + n) + (Thời hạn B − Ngày bắt đầu B)` — tức **giữ nguyên thời lượng của B**
  và dịch cả hai mốc, **kể cả khi phải kéo B sớm lại**.
- **Chặn vòng lặp**: *"Nếu có công việc phụ thuộc tạo vòng lặp thì hệ thống cảnh báo không cho tạo"*.
- **Cảnh báo khi sửa đầu bị phụ thuộc**: popup *"Hành động này làm thay đổi thời gian phụ thuộc…"*.
- **Việc đã hoàn thành thì ràng buộc hết hiệu lực** (TH1 bài logic), nhưng việc trước đã hoàn thành mà đổi
  hạn thì việc sau **vẫn dịch** (TH2).
- **Phân quyền tạo phụ thuộc** đi theo quyền sửa ngày bắt đầu/thời hạn: người được giao việc không có quyền
  sửa thời hạn thì **không tạo được** phụ thuộc.
- **Nhập phụ thuộc bằng Excel** (bài riêng): cột `Key` + cột `Phụ thuộc` với cú pháp `{Key}{Quan hệ}{Thời
  gian}` viết liền — `1FS1d1h`, nhiều phụ thuộc cách nhau bằng dấu phẩy.
- **Xuất sơ đồ Gantt ra Excel** (bài riêng), tùy chọn khoảng thời gian và có xuất việc con hay không.

### 2.4 Việc lặp lại — bốn chu kỳ, điều kiện lặp rất chi tiết

Bài *"Cách tạo công việc lặp lại"* (bài dài nhất, 4 ví dụ nghiệp vụ):

- Chu kỳ: **hàng ngày / tuần / tháng / quý / năm**, mỗi chu kỳ có bộ điều kiện riêng.
- Theo ngày: *Vòng lặp* = N ngày + *Ngày thứ mấy trong chu kỳ* = "2,5" (ngày thứ 2 và thứ 5 của chu kỳ 7
  ngày).
- Theo tuần: *Vòng lặp* = N tuần + *Tuần thứ mấy trong chu kỳ* + *Thứ nào trong tuần* (chọn nhiều).
- Theo tháng: hai loại điều kiện — *Tháng–Ngày trong tháng* (chọn được **"ngày cuối cùng"**, và ngày 31 thì
  tháng ngắn **bỏ qua không sinh việc**) hoặc *Tháng–Thứ trong tuần* + **lần thứ mấy trong tháng**.
- Theo năm: *Năm–ngày cụ thể* / *Năm–Tháng–Ngày trong tháng* / *Năm–Tháng–Thứ trong tuần*.
- *Thời hạn* nhập bằng **số giờ tính từ 00h00 ngày sinh việc** (15h30 cùng ngày = `15.5`; 15h30 hôm sau =
  `39.5`).
- *Tùy chọn nâng cao*: sinh kèm **việc con và Todo** (mỗi dòng một việc).
- Sinh trước: *"công việc lặp lại ngày thứ (n+1) sẽ được sinh ra lúc 7h của ngày có công việc lặp lại thứ
  n"*, và xem trước được **10 ngày gần nhất** sẽ sinh.

### 2.5 Vòng đời công việc: trạng thái, đánh giá, thất bại, kết quả

- **Bộ lọc trạng thái** (bài FAQ *"Ý nghĩa bộ lọc trạng thái công việc"*) — 13 lát: Tất cả · Giao cho tôi ·
  Đang thực hiện (Cần làm & đang làm) · Đang thực hiện & chưa đánh giá · Cần làm · Đang làm · Đã hoàn thành
  · Đang chờ đánh giá · Hoàn thành muộn · Quá hạn · Đánh dấu sao · Khẩn cấp · Quan trọng.
  *Cần làm* = chưa có ngày bắt đầu **hoặc ngày bắt đầu còn ở tương lai*.
- **Đánh giá (review) trước khi hoàn thành** (bài riêng): bật ở dự án; chọn *người giao việc là người đánh
  giá* hoặc **@tag danh sách người đánh giá**; có **SLA cho người đánh giá**; đánh giá cả việc con hay
  không. Luật tinh tế: việc giao cho chính quản lý phòng ban thì **nhảy thẳng Hoàn thành, không qua đánh
  giá**; và *"tick hoàn thành trước deadline nhưng người đánh giá đánh giá sau deadline → vẫn ghi Hoàn thành
  đúng hạn"*.
- **Người đánh giá theo từng NHÓM công việc** (bài *"Đánh giá công việc theo nhóm, dự án/phòng ban"*): mỗi
  nhóm công việc gán được người đánh giá riêng.
- **Trạng thái Thất bại** (bài riêng): bật/tắt ở dự án; **danh sách lý do thất bại cấu hình sẵn, bắt buộc
  chọn**; phân quyền riêng ai được đánh dấu (mặc định Owner + quản lý dự án, mở thêm cho người
  giao/nhận/theo dõi); chuyển qua lại được với Đang làm/Hoàn thành, nhưng **việc đang Chờ đánh giá thì
  không chuyển thẳng sang Thất bại được**.
- **Kết quả công việc** (bài *"Cách cập nhật kết quả công việc"*): nhập text hoặc tải tệp (tối đa 700 tệp,
  mỗi lần 10) **+ % hoàn thành** (bật bằng công tắc *"Cho phép hoàn thành phần trăm công việc"*).
- **Trường tùy chỉnh RIÊNG cho Kết quả công việc** (bài riêng) — khác với trường tùy chỉnh của công việc.
- **Thời lượng công việc định mức** (bài riêng): đặt **theo NHÓM công việc** rồi **áp xuống mọi việc trong
  nhóm** (kể cả việc lặp lại sinh sau), sửa riêng được từng việc; báo cáo tổng thời lượng theo dự án và theo
  từng người.

### 2.6 Trường tùy chỉnh — đây là "công cụ dựng", và nó có BẢNG + CÔNG THỨC

Bài *"Thiết lập trường dữ liệu tùy chỉnh trong dự án/phòng ban"* liệt kê kiểu dữ liệu: số nguyên · số thập
phân · văn bản ngắn · văn bản đoạn · ngày · ngày giờ · một lựa chọn · nhiều lựa chọn · checkbox · tập tin ·
**tiêu đề** · **bảng** · **công thức**.

Kiểu **Bảng** có hẳn mục hướng dẫn riêng: mỗi cột có tên, kiểu (gồm cả *Công thức*), **độ rộng theo tỷ lệ**,
cờ **bắt buộc**, cờ **Tổng** (hiện một hàng tổng cuối bảng). Công thức *"hỗ trợ các phép tính cộng trừ nhân
chia và các hàm tính excel"*, nhập `$` để chọn biến là các ô số/lựa chọn phía trên. Đây chính là **động cơ
công thức kiểu Excel** mà `KET-LUAN-BASE-LA-CAI-KHUON.md` đã gặp ở HRM, lần này nằm trong công việc.

Nhập/xuất trường tùy chỉnh bằng Excel có **ba bài** riêng: nhập khai báo trường (5 cột
`Name/Type/Content/Required/Input key`, bảng thì thêm sheet riêng đặt tên bằng `input_key`), xuất khai báo
trường, và **cập nhật nội dung trường của hàng loạt việc** theo `Mã công việc (ID)`. Giới hạn **100 trường**
một dự án.

### 2.7 Giao việc: một người nhận, nhưng có bốn đường đi vòng

Bài FAQ *"Một công việc cần nhiều người tham gia thì làm thế nào?"* nói rõ triết lý: *"để đảm bảo nhân sự
xác định được trách nhiệm của mình … mỗi công việc chỉ giao được cho 1 cá nhân"*. Ba cách xử lý khi cần
nhiều người: thêm vào **người theo dõi** (không tính vào báo cáo), tách **việc con** cho từng người, hoặc
**"Giao công việc cho nhiều thành viên"** sinh N việc một lần (tag tối đa **100 username**, hoặc chọn nhanh
cả nhóm người dùng đã dựng trên Base Account).

Thêm: **giao việc cho người ngoài phòng ban/dự án**; **ủy quyền giao việc** (bài riêng) — ủy quyền cho tối
đa **10 người** thay mặt mình giao việc, và khi tạo việc thì chọn *"Người giao việc"* trong danh sách ủy
quyền; **người theo dõi** tối đa **300** một việc, thêm được cả theo nhóm.

### 2.8 Phân quyền — ba tầng, và tầng dự án toàn là công tắc

- **Tầng hệ thống** (bài FAQ phân quyền tài khoản): Owner / Admin / Member. *"App Admin của Wework **không**
  có quyền chỉnh sửa/setup các dự án trên hệ thống"* — chỉ được tạo dự án, tạo department, xem báo cáo hệ
  thống, và **chỉ xuất được công việc của chính mình**.
- **Tầng cấu hình hệ thống**: *Quyền tạo dự án mới* / *Quyền tạo phòng ban mới* (bài riêng); *Quản lý
  phòng ban/dự án có thể xóa phòng ban/dự án* — Có/Không (bài riêng, nằm trong "Cài đặt nâng cao dành cho
  quản trị viên hệ thống").
- **Tầng dự án** (bài *"Thiết lập phân quyền sử dụng trong phòng ban/dự án"*) — ba khối:
  1. **Phân quyền theo loại tài khoản** (Owner/Quản lý mặc định có; tick để mở cho *thành viên* và *khách*).
  2. **Phân quyền chỉnh sửa–cập nhật công việc**.
  3. **GIỚI HẠN ĐẶC BIỆT ĐỐI VỚI NGƯỜI ĐƯỢC GIAO VIỆC** — ba ô tick *siết lại* quyền mặc định của người
     nhận việc (bài *"Thiết lập quyền chỉnh sửa thông tin công việc với người nhận việc"*).
- **Quyền xem việc của người khác là một công tắc** (bài *"Thiết lập quyền xem công việc trong từng phòng
  ban / dự án"*): mặc định thành viên **không** xem việc của nhau; tick mới xem được việc người khác và việc
  chưa được giao. *"Người theo dõi chỉ xem được công việc được tag."*
- Owner tự thêm mình làm quản lý dự án (bài riêng) và xem toàn hệ thống qua tab *"Tất cả (cho quản trị)"*.

### 2.9 Báo cáo — ba tầng, và một dashboard tự dựng

- **Báo cáo hệ thống** (chỉ Owner/App Admin): tổng quan · trạng thái công việc 4 loại · **Thành viên xuất
  sắc** (top 5) · công việc không đúng hạn · **Ma trận Eisenhower** (trục Important × Urgent) · công việc
  chờ review · quá trình hoàn thành theo ngày · tổng hợp theo tuần · chi tiết theo thành viên · **Còn nhiều
  việc nhất** (top 10) · **Làm muộn nhiều nhất** (top 10) · theo department/phòng ban/dự án · **Báo cáo
  tổng hợp dự án theo 6 trạng thái** (trong kế hoạch, cần điều chỉnh, khẩn cấp, đóng-hoàn thành, đóng-chưa
  hoàn thành, đóng-tạm dừng) · danh sách mục tiêu · **Tag clouds** · **Unit statistics** (trung bình việc
  mới/tuần, việc/người/tuần, việc/dự án, tổng số bình luận).
- **Dashboard tùy chỉnh** (bài riêng): tối đa **10 dashboard**, mỗi dashboard nhiều widget, chọn **loại biểu
  đồ** và định nghĩa dữ liệu, có bộ lọc dùng chung cho mọi widget trên dashboard. Giới hạn 50.000 việc.
  Phân quyền 4 mức, trong đó *"thành viên thường làm quản trị của 1 Department: hiển thị menu Báo cáo nhưng
  không hiển thị tab Dashboard tùy chỉnh"*.
- **Báo cáo theo thành viên** + **Nhân viên của tôi (My team)**: Overview / Tasklist / **Timeline (Gantt)**,
  lấy theo **quản lý trực tiếp trên Base Account**, *"áp dụng cho tất cả các dự án (không cần Quản lý và
  nhân viên phải cùng dự án)"*.
- **Công việc của tôi (My Tasks)**: 4 phạm vi vai trò · **6 kiểu "Nhóm theo"** (thời hạn, trạng thái, ngày
  bắt đầu, người giao, người thực hiện, dự án) · **custom view** lưu lại được (Bảng / Gantt / Lịch biểu),
  đổi tên/nhân bản/xóa được nhưng **không đổi được dạng view**.
- **Reminders** (bài riêng): tab *Quan trọng* (±7 ngày) / *Hôm nay* / *Muộn* + lịch biểu.

### 2.10 Nhân bản, mẫu, nhập/xuất

- **Nhân bản dự án/phòng ban**: 10 nhóm tùy chọn giữ lại (công việc & nhóm việc / người giao / người nhận /
  người theo dõi / hạn — kèm **cộng thêm số giờ so với hạn cũ** / trường tùy chỉnh / checklist / việc con /
  hạn của việc con / và tick riêng cho Người quản trị, Thành viên, Tùy chọn chung, Phân quyền sử dụng, Danh
  sách nhãn, **Thiết lập webhook**).
- **Nhân bản công việc trong dự án** (14 mục giữ lại được; **không** giữ được: người tạo việc, trường tùy
  chỉnh dạng tệp, **bình luận**, kết quả công việc, hạn của việc con) và **nhân bản công việc sang dự án
  khác** (bài riêng).
- **Dự án mẫu** (bài *"Cách tạo, chỉnh sửa, xóa dự án mẫu"*): mẫu gồm **nhóm công việc + trường tùy chỉnh +
  các quyền với công việc + danh sách nhãn** — **không gồm công việc**; chia sẻ mẫu cho thành viên/phòng ban
  cụ thể. Ngoài ra **Base Template**: thư viện mẫu dựng sẵn của Base.
- **Nhập Excel**: công việc (nhóm việc = dòng **in đậm kết thúc bằng ":"**, việc con = **`#`, `##`, `###`**
  theo cấp) · việc con vào việc cha có sẵn (**chỉ 1 cấp**) · việc kèm phụ thuộc · cập nhật thời gian bắt
  đầu/hoàn thành (**tối đa 300 việc/lần**) · cập nhật nội dung trường tùy chỉnh · **tạo dự án/phòng ban
  hàng loạt** (có `Dept ID`, `inhouse|guest`, `ontrack|offtrack`, màu 1–9).
- **Xuất Excel**: công việc một dự án · **nhiều dự án cùng lúc** (chỉ owner/app admin, tối đa 500 dự án /
  3000 việc / 5000 việc con) · sơ đồ Gantt · trường tùy chỉnh · **công việc với dữ liệu dạng bảng** (mở rộng
  từng cột của bảng). Định nghĩa *"đang thực hiện trong khoảng X–Y"* được viết thành 4 tập hợp, dùng chung
  cho mọi báo cáo.

### 2.11 Liên kết sang app khác

- **Tạo đề xuất/nhiệm vụ ngay trong công việc** (bài *"Tạo đề xuất trong công việc liên kết giữa Wework và
  Request/ Workflow"*): *"thay vì thiết lập webhook hoặc tạo thủ công rồi dán link vào mô tả"* — chọn app,
  chọn nhóm đề xuất/quy trình **mình có quyền dùng**, điền form của app kia ngay tại màn công việc; tạo được
  **nhiều liên kết**.
- **Mục tiêu**: một việc gắn **một** mục tiêu (milestone của dự án); trang quản lý mục tiêu hiện tổng số
  việc gắn theo mục tiêu và **% hoàn thành mục tiêu**.
- **Google Calendar / iCalendar**: thêm một việc vào lịch cá nhân từ màn chi tiết việc (bài riêng).
- **Tài liệu dự án**: cây thư mục ≤ **4 cấp**, ≤ 500 thư mục, tài liệu không giới hạn; **copy cả thư mục
  sang dự án khác** (bài riêng).
- **Thảo luận**: tab *Thảo luận* của dự án/phòng ban, số lượng không giới hạn; API `topic/list` có phân
  trang và **sắp xếp** (`oldest` / `create` / `last_update`) ⇒ là **chủ đề**, không phải luồng bình luận
  phẳng.
- **Email thông báo theo từng dự án** (bài riêng, chỉ quản lý dự án bật/tắt; API: `setting_email=1`).

### 2.12 Tác vụ hàng loạt — bài toán bàn giao nhân sự

Bài *"Tác vụ hàng loạt"*: chọn **một người**, rồi trên tab Công việc **thay thế hàng loạt** người nhận
việc / người giao việc / thêm người theo dõi; trên tab Dự án/Phòng ban **thay thế vai trò / hạ quyền quản lý
xuống thành viên / xóa khỏi dự án**. *"Chỉ phân quyền Owner – Quản trị cấp cao có quyền thiết lập"*. Mọi thay
đổi ghi vào **Lịch sử hoạt động**.

### 2.13 Hai con số đáng nhớ khác

Dự án/phòng ban hiển thị ngoài menu: **300 (web) / 1000 (mobile)** → sinh ra hẳn một bài *"Cách chọn phòng
ban/dự án ưu tiên"* với cơ chế thay thế 1-đổi-1 khi vượt quá. Dự án: 500 người tham gia / 100 quản lý; nhãn
100 một dự án và 100 một việc; mô tả và mỗi ô text **65.535 ký tự**.

---

## 3. CloneBase `tasks` có gì

**67 đường dẫn API** (nhiều đường mang 2–3 phương thức), chia 5 tệp:
[core.rs](../../crates/platform-web/src/tasks/core.rs) 21 · [ext.rs](../../crates/platform-web/src/tasks/ext.rs) 19 ·
[project.rs](../../crates/platform-web/src/tasks/project.rs) 22 · [recurring.rs](../../crates/platform-web/src/tasks/recurring.rs) 4 ·
[score.rs](../../crates/platform-web/src/tasks/score.rs) 1.

**23 bảng**: `task_projects`, `task_project_members`, `task_sections`, `tasks`, `task_participants`,
`task_checklist`, `task_history`, `task_extensions` ([0004_tasks.sql](../../crates/platform-core/migrations/0004_tasks.sql));
`task_recurrences`, `task_recurrence_runs`, `task_milestones`, `task_fields`, `task_field_values`,
`task_dependencies`, `task_labels`, `task_label_links`, `task_views`, `task_project_folders`,
`task_project_docs`, `task_project_history`, `task_templates`, `task_completion_edits`
([0006_tasks_full.sql](../../crates/platform-core/migrations/0006_tasks_full.sql)); `tk_scores`
([0601_goi6_hop_dat_cho_viec.sql:22](../../crates/platform-core/migrations/0601_goi6_hop_dat_cho_viec.sql#L22)).

### 3.1 Vòng đời và các giá trị hợp lệ — khai báo một chỗ

[service.rs:10–16](../../crates/platform-web/src/tasks/service.rs#L10):
`STATUS` = todo · doing · review · done · cancelled ·
`PRIORITIES` = low · normal · high · urgent ·
`DEP_TYPES` = FS · SS · FF · SF ·
`LABEL_TONES` 7 màu ·
`FIELD_TYPES` **13 kiểu** = text · textarea · int · decimal · **money** · date · datetime · select ·
multiselect · checkbox · **user** · file · heading.

Luồng duyệt kết quả là **tuyến riêng, không phải cờ**: `start` → `submit` → `approve` / `return` (trả lại),
cùng `cancel`, `reopen`, `progress`, `move`
([core.rs:755](../../crates/platform-web/src/tasks/core.rs#L755), [:799](../../crates/platform-web/src/tasks/core.rs#L799),
[:837](../../crates/platform-web/src/tasks/core.rs#L837), [:883](../../crates/platform-web/src/tasks/core.rs#L883)).
Cột chuẩn cho kết quả: `progress`, `quality`, `quality_note`, `approved_by`, `approved_at`,
`require_approval` ([0004_tasks.sql:25–29](../../crates/platform-core/migrations/0004_tasks.sql#L25)).

### 3.2 Form tạo việc — 21 trường

[TASK_SCHEMA, core.rs:324](../../crates/platform-web/src/tasks/core.rs#L324): tên · mô tả · **sản phẩm đầu
ra** · người chủ trì · ưu tiên · ngày bắt đầu · hạn · dự án · nhóm việc · **việc cha** · **người phối hợp**
· người theo dõi · cần duyệt · nguồn + mã nguồn · **thời lượng định mức** · khẩn cấp · quan trọng · nhãn ·
trường tùy chỉnh.

### 3.3 Dự án — 9 trường + 6 công tắc

[PROJECT_SCHEMA, project.rs:70](../../crates/platform-web/src/tasks/project.rs#L70): tên · **mã** · mô tả ·
phòng · chủ trì · **phạm vi** (members/department/public) · màu · ngày bắt đầu · ngày kết thúc.
Công tắc ([project.rs:397](../../crates/platform-web/src/tasks/project.rs#L397)): `dep_mode` warn/**block** ·
`dep_auto_shift` · `lock_result` · `require_due` · `require_description` · `weight_mode` equal/**hours**.

### 3.4 Phụ thuộc — có đủ logic, không chỉ có bảng

`enforce_order` ([service.rs:640](../../crates/platform-web/src/tasks/service.rs#L641)) kiểm thứ tự lúc bắt
đầu/hoàn thành theo đúng ngữ nghĩa bốn quan hệ, dự án `block` thì chặn 400, `warn` thì trả cảnh báo **và ghi
lịch sử việc**. `constraint` ([:672](../../crates/platform-web/src/tasks/service.rs#L671)) tính mốc ràng
buộc, `date_violations` ([:682](../../crates/platform-web/src/tasks/service.rs#L683)) báo ngày sai,
`auto_shift` ([:697](../../crates/platform-web/src/tasks/service.rs#L697)) tự dời dây chuyền việc sau (chặn
2000 bước). Có phát hiện vòng lặp (duyệt BFS, cận 5000 nút,
[:634](../../crates/platform-web/src/tasks/service.rs#L634)).

### 3.5 Việc lặp — 21 trường cấu hình

[recurring.rs:215–236](../../crates/platform-web/src/tasks/recurring.rs#L215): `frequency` **weekly ·
monthly · quarterly · yearly**; `weekday` 0–6; `day_of_month` 1–31; `month_of_year` 1–12; `due_rule`
`period_end`/`days_after` + `due_days`; `create_days_before` 0–30; `title_suffix` (gắn tên kỳ vào tên việc);
sinh kèm **việc con qua `collaborators`/`followers`/`checklist`** lưu dạng JSON
([0006_tasks_full.sql:7](../../crates/platform-core/migrations/0006_tasks_full.sql#L7)); chống sinh trùng
bằng `task_recurrence_runs (recurrence_id, period_key)`. Hạn tính theo **ngày làm việc**
(`cal.add_working_days`, [recurring.rs:128](../../crates/platform-web/src/tasks/recurring.rs#L128)).

### 3.6 Trường tùy chỉnh — có điều kiện hiện

`task_fields` ([0006_tasks_full.sql:45](../../crates/platform-core/migrations/0006_tasks_full.sql#L45)):
`options`, `required`, **`show_in_list`**, **`cond_field_id` + `cond_values`** (chỉ hiện khi trường khác
nhận một trong các giá trị), `help`, `sort_order`. Hàm `vis`
([service.rs:97](../../crates/platform-web/src/tasks/service.rs#L97)) duyệt chuỗi điều kiện tối đa 20 cấp.
Có `POST /api/tasks/projects/{id}/fields/order` để sắp lại thứ tự.

### 3.7 Thao tác hàng loạt — 8 hành động, 500 việc/lần

[ext.rs, SCHEMA của `bulk`](../../crates/platform-web/src/tasks/ext.rs#L739): `status` · `due` (đặt mới hoặc
**dời N ngày**, −365…365) · `assignee` · `followers` · `move` · `delete` · `labels` (add/remove/set) ·
`flags`. Hủy hàng loạt **bắt buộc ghi lý do**.

### 3.8 Báo cáo và xuất

`counts` · `report` · `team` · **`matrix`** (ma trận Eisenhower, 6 phạm vi mine/assigned/team/dept/involved/all)
· **`hours-report`** (tải việc theo người, công suất = số ngày làm việc × `hours_per_day`) ·
`export/gantt` · `projects/{id}/overview` · `projects/{id}/progress` (báo cáo tiến độ có **tỷ trọng theo giờ
định mức** và **chỉ số SPI** với ngưỡng cảnh báo `spi_warn`,
[project.rs:932](../../crates/platform-web/src/tasks/project.rs#L932)) · `projects/{id}/activity`. Xuất
Excel tự dựng, không phụ thuộc thư viện ([xlsx.rs](../../crates/platform-web/src/tasks/xlsx.rs)).

### 3.9 Mẫu dự án — chứa cả công việc

`snapshot`/`instantiate` ([project.rs:1378](../../crates/platform-web/src/tasks/project.rs#L1378),
[:1195](../../crates/platform-web/src/tasks/project.rs#L1195)) lưu: nhóm việc · trường tùy chỉnh **kèm quan
hệ điều kiện** · công việc **nhiều cấp** với `start_offset`/`due_offset` **lệch tương đối** · phụ thuộc kèm
`lag_days` · mốc · nhãn · checklist · (tùy chọn) người. Dựng lại thì tính ngày từ ngày bắt đầu mới.

### 3.10 Quyền — hai lớp, luật nằm trong mã

Năm quyền `tasks.create`, `tasks.project.create`, `tasks.view_all`, `tasks.report`, `tasks.config` + mặc
định theo vai trò director/manager/hr/clerk/staff ([tasks.rs](../../crates/platform-web/src/tasks.rs)).
Per-object: `can_view_project` · `can_manage_project` · `can_view` · `can_manage` · `can_work` ·
`is_collaborator` · `locked_for` ([service.rs:183–287](../../crates/platform-web/src/tasks/service.rs#L183)),
cộng `visible_where` ghép thẳng vào SQL ([:298](../../crates/platform-web/src/tasks/service.rs#L298)) — phủ
cả **quản lý trực tiếp** (`users.manager_id`) và **quản lý phòng** (`managed_dept_ids`).

### 3.11 Bình luận và tài liệu

`task` và `task_project` nằm trong sổ thực thể per-object
([core_comments.rs:32](../../crates/platform-web/src/core_comments.rs#L32)), `TaskEntity`/`TaskProjectEntity`
cài `can_view`/`can_comment`/`can_attach` ([tasks.rs](../../crates/platform-web/src/tasks.rs)). Tài liệu dự
án: cây thư mục `task_project_folders(parent_id)` + `task_project_docs`, có di chuyển tài liệu giữa thư mục.

---

## 4. KHÁC BIỆT THẬT

| # | Khác biệt | Base (bằng chứng) | CloneBase (bằng chứng) |
|---|---|---|---|
| 1 | **Hai môi trường Dự án / Phòng ban, mỗi loại bốn dạng xem riêng** (Stream, Period cho phòng ban; Gantt cho dự án) | Bài *"Phân biệt Dự án (project) và Phòng ban (team)"*; API `project/create` có `metatype` = `"project"` hoặc `"team"`; bài *"Chuyển loại dự án / phòng ban"* | **Một loại duy nhất.** `task_projects` không có cột `metatype`/loại ([0004_tasks.sql:6](../../crates/platform-core/migrations/0004_tasks.sql#L6)). Không có Stream/Period view — tương đương chỉ có nhánh "dự án" |
| 2 | **Department là thực thể riêng của Wework**, có quản lý riêng, chứa dự án và quản lý mục tiêu của chúng | Bài *"Cách tạo mới 1 Department"*; 7 endpoint `dept/*` kể cả `dept/manager/add` | `department_id` trỏ thẳng vào `departments` của cơ quan ([0004_tasks.sql:8](../../crates/platform-core/migrations/0004_tasks.sql#L8)); không có quản lý department riêng cho phân hệ việc. **Cố ý**: phòng ban của Ban là cơ cấu tổ chức thật, không phải nhóm dự án tự đặt |
| 3 | **Trường tùy chỉnh dạng BẢNG + dạng CÔNG THỨC** (cột có kiểu, độ rộng theo tỷ lệ, cờ bắt buộc, hàng Tổng; công thức kiểu Excel trên biến `$`) | Bài *"Thiết lập trường dữ liệu tùy chỉnh trong dự án/phòng ban"* mục 2; API `task/custom.table`; bài *"Xuất công việc với dữ liệu dạng bảng"* | `FIELD_TYPES` **13 kiểu, không có `table`, không có `formula`** ([service.rs:14](../../crates/platform-web/src/tasks/service.rs#L14)). Bảng + công thức của CloneBase nằm ở phân hệ `tables` riêng, **không nhúng được vào công việc** |
| 4 | **Trường tùy chỉnh RIÊNG cho Kết quả công việc**, tách khỏi trường của công việc | Bài *"Thiết lập trường dữ liệu tùy chỉnh cho Kết quả công việc"* | Kết quả là **một ô text** `result` + `expected_output` ([0004_tasks.sql:27](../../crates/platform-core/migrations/0004_tasks.sql#L27)); `task_fields` chỉ gắn vào công việc, không có bộ trường thứ hai cho kết quả |
| 5 | **Chu kỳ lặp theo NGÀY** và các điều kiện lặp tinh vi: *vòng lặp N ngày + ngày thứ k trong chu kỳ*, *tuần thứ mấy trong chu kỳ*, **ngày cuối cùng của tháng**, **thứ Hai lần thứ n trong tháng** | Bài *"Cách tạo công việc lặp lại"*, 4 ví dụ nghiệp vụ | `frequency` chỉ **weekly/monthly/quarterly/yearly** ([recurring.rs:225](../../crates/platform-web/src/tasks/recurring.rs#L225)); theo tháng chỉ có `day_of_month` 1–31 ([:227](../../crates/platform-web/src/tasks/recurring.rs#L227)) — **không** có "ngày cuối cùng", **không** có "thứ thứ n trong tháng", **không** có chu kỳ ngày |
| 6 | **Thời gian phụ thuộc tính theo ngày + GIỜ**, nhận cả số âm | Bài *"Cách tạo Công việc phụ thuộc"* (ô giờ < 24h); bài nhập Excel: `1FS1d1h`, `-3d6h` | `lag_days INTEGER` ([0006_tasks_full.sql:56](../../crates/platform-core/migrations/0006_tasks_full.sql#L56)) — **chỉ ngày**, không có phần giờ |
| 7 | **Phụ thuộc tự tính lại ngày theo cả hai chiều**: việc sau bị **kéo sớm lại** nếu việc trước xong sớm, giữ nguyên thời lượng; và cảnh báo khi sửa đầu bị phụ thuộc | Bài *"Giải thích logic Công việc phụ thuộc"*, 4 công thức; popup *"Hành động này làm thay đổi thời gian phụ thuộc…"* | `auto_shift` **chỉ dời về sau**: `if cur.is_empty() \|\| cur >= date { continue }` ([service.rs:726](../../crates/platform-web/src/tasks/service.rs#L723)). Việc trước xong sớm thì việc sau **đứng yên** |
| 8 | **Nhập phụ thuộc bằng Excel** (cột `Key` + cột `Phụ thuộc` cú pháp `{Key}{Quan hệ}{Thời gian}`) | Bài *"Nhập công việc phụ thuộc bằng file Excel"* | `HEADERS` của nhập Excel có **17 cột, không cột phụ thuộc nào** ([ext.rs:885](../../crates/platform-web/src/tasks/ext.rs#L885)). Phụ thuộc chỉ tạo qua `POST /api/tasks/{id}/deps` hoặc theo mẫu dự án |
| 9 | **Trạng thái Thất bại** riêng, có **danh sách lý do cấu hình sẵn bắt buộc chọn** và phân quyền riêng ai được đánh dấu | Bài *"Thiết lập tính năng đánh dấu Thất bại công việc"* | Chỉ `cancelled` trong 5 trạng thái ([service.rs:10](../../crates/platform-web/src/tasks/service.rs#L10)); lý do là **ghi chú tự do bắt buộc nhập**, không phải danh mục ([`bulk`, ext.rs](../../crates/platform-web/src/tasks/ext.rs#L775)). Hủy ≠ thất bại: không phân biệt "không đạt yêu cầu" với "không làm nữa" |
| 10 | **Người đánh giá gán theo từng NHÓM công việc**, và **SLA cho người đánh giá** | Bài *"Đánh giá công việc theo nhóm, dự án/phòng ban"*; bài review có mục *SLA* | `task_sections` chỉ có `id, project_id, name, sort_order` ([0004_tasks.sql:16](../../crates/platform-core/migrations/0004_tasks.sql#L16)) — không có người đánh giá. Duyệt luôn theo người giao/quản lý ([core.rs:837](../../crates/platform-web/src/tasks/core.rs#L837)); **không có SLA duyệt** |
| 11 | **Quyền xem việc của người khác là công tắc của từng dự án**, mặc định TẮT; cộng **"Giới hạn đặc biệt đối với người được giao việc"** (3 ô siết quyền mặc định) | Bài *"Thiết lập quyền xem công việc trong từng phòng ban/dự án"*; bài *"Thiết lập phân quyền sử dụng"* khối 2 và 3 | 6 công tắc dự án **không có công tắc quyền nào** ([project.rs:397](../../crates/platform-web/src/tasks/project.rs#L397)). Luật cứng trong mã, và **thành viên dự án mặc định XEM ĐƯỢC mọi việc trong dự án** (`task_project_members` là một nhánh của `visible_where`, [service.rs:298](../../crates/platform-web/src/tasks/service.rs#L298)) — **ngược mặc định của Base** |
| 12 | **Ủy quyền giao việc**: tối đa 10 người thay mặt mình giao việc, chọn "người giao việc" ngay trong form tạo | Bài *"Cách ủy quyền giao việc cho người khác"*; trang Thành viên có tab *Ủy quyền giao việc* | `dl_delegations` có **3 phạm vi: requests, timeoff, workflow** ([delegation.rs:25](../../crates/platform-web/src/delegation.rs#L25)) — **không có phạm vi công việc**. `assigner_id` luôn là người bấm tạo |
| 13 | **Mốc/Mục tiêu dự án gắn công việc**, có **người phụ trách** và **% hoàn thành** tính từ việc gắn vào | Bài *"Thiết lập mục tiêu trong Dự án/Phòng ban"*: 1 việc gắn 1 mục tiêu; cột *Mục tiêu* trong file nhập Excel | `task_milestones` chỉ có `name, date, status, description` ([0006_tasks_full.sql:26](../../crates/platform-core/migrations/0006_tasks_full.sql#L26)) — **không có người phụ trách**, **không có bảng nối việc–mốc**. Mốc là vạch trên Gantt, không phải mục tiêu |
| 14 | **Tài khoản KHÁCH trong dự án làm việc với khách hàng** | API `project/create`: `external` = `0: Inhouse, 1: Work with guest`; bài tạo dự án: *"Phân loại dự án: nội bộ / làm việc với khách hàng (có thể thêm tài khoản khách)"*; phân quyền dự án có cột *khách* | Không có cột tương ứng ([0004_tasks.sql:6](../../crates/platform-core/migrations/0004_tasks.sql#L6)). **Cố ý**: dự án của Ban không mời người ngoài vào xem việc |
| 15 | **Trạng thái sức khỏe dự án** (đúng tiến độ / chậm / rủi ro cao) và **trạng thái đóng** (thành công / thất bại / hủy) + *Dừng nhắc nhở công việc* khi đóng | Bài *"Cách đóng hoặc mở 1 dự án"*; báo cáo hệ thống thống kê dự án theo **6 trạng thái** | Chỉ `active` / `closed`, không lý do, không trạng thái sức khỏe ([project.rs:204](../../crates/platform-web/src/tasks/project.rs#L204)) |
| 16 | **Thảo luận dự án là CHỦ ĐỀ** (phân trang, sắp xếp theo mới/cũ/cập nhật) | API `topic/list` (`page`, `per_page`, `sort=oldest\|create\|last_update`) + `topic/get`; FAQ giới hạn: *"số lượng thảo luận trong 1 dự án/phòng ban: không giới hạn"* | Bình luận **phẳng** trên thực thể `task_project` ([core_comments.rs:32](../../crates/platform-web/src/core_comments.rs#L32)) — không có chủ đề có tiêu đề, không phân trang theo chủ đề |
| 17 | **Thời lượng định mức đặt theo NHÓM công việc rồi áp xuống mọi việc trong nhóm**, kể cả việc lặp sinh sau | Bài *"Thời lượng công việc định mức"* | `estimated_hours` **chỉ ở từng việc** ([0006_tasks_full.sql:40](../../crates/platform-core/migrations/0006_tasks_full.sql#L40)); `task_sections` không có cột giờ |
| 18 | **Nhân bản công việc SANG dự án/phòng ban khác**, kèm tùy chọn giữ việc con/checklist/hạn | Bài *"Nhân bản công việc sang dự án/phòng ban khác"* | `clone` **giữ nguyên dự án gốc** ([core.rs:639](../../crates/platform-web/src/tasks/core.rs#L639)); muốn đổi dự án phải dùng `move` (chuyển hẳn, không nhân bản) |
| 19 | **Giao một việc cho nhiều người một lần** (sinh N việc, tag tối đa 100 username hoặc cả nhóm người dùng từ Account) | Bài *"Giao công việc cho nhiều người"*; FAQ *"Một công việc cần nhiều người tham gia…"* cách 3 | Không có đường sinh hàng loạt theo danh sách người. `assignee_id` đơn + `collaborators`; `bulk` chỉ **thay** người chủ trì của việc đã có ([ext.rs](../../crates/platform-web/src/tasks/ext.rs#L739)) |
| 20 | **Dashboard tùy chỉnh trong chính phân hệ** (10 dashboard, tự chọn loại biểu đồ và dữ liệu, bộ lọc dùng chung) | Bài *"Báo cáo - Tạo Dashboard tùy chỉnh theo nhu cầu"* | Báo cáo của `tasks` là **tập tuyến cố định** (`report`, `counts`, `matrix`, `hours-report`, `overview`, `progress`). Phân hệ `dashboard` riêng có bảng tin ghép được, nhưng widget là **khóa chọn từ danh mục dựng sẵn** chứ không phải biểu đồ tự định nghĩa dữ liệu: `widgets TEXT … JSON [{ key, size }]` ([0023_dashboard.sql:12](../../crates/platform-core/migrations/0023_dashboard.sql#L12)) |
| 21 | **Thêm việc vào Google Calendar / iCalendar** từ màn chi tiết việc | Bài *"Thêm công việc vào Google calendar?"* | Không có tuyến xuất lịch nào trong 67 đường dẫn của `tasks` |
| 22 | **Giới hạn số việc con và số cấp** (100 việc con / việc, hiển thị 10 cấp) | Bài FAQ *"Các con số giới hạn trong Wework"* | `create_task` kiểm việc cha tồn tại + quyền, **không có cận nào cho số việc con hay độ sâu** ([service.rs:781](../../crates/platform-web/src/tasks/service.rs#L781)). Đây là chỗ **nên thêm cận**, không phải chỗ đã bằng Base |

### CloneBase có mà Base (theo 93 bài + API) KHÔNG có

| # | Chức năng | Bằng chứng |
|---|---|---|
| A | **Xin gia hạn có duyệt** — người làm đề nghị dời hạn kèm lý do, người giao quyết, lưu cả hạn cũ và hạn mới | `task_extensions` ([0004_tasks.sql:54](../../crates/platform-core/migrations/0004_tasks.sql#L54)); `request_extension` ([core.rs:990](../../crates/platform-web/src/tasks/core.rs#L990)) + `decide_extension` ([:1030](../../crates/platform-web/src/tasks/core.rs#L1030)). Base chỉ cho người có quyền **sửa thẳng** thời hạn |
| B | **Chấm điểm 0–10 tách khỏi bước duyệt Đạt/Không đạt**, và chặn tự chấm việc người khác giao cho mình | `tk_scores` ([0601_goi6_hop_dat_cho_viec.sql:22](../../crates/platform-core/migrations/0601_goi6_hop_dat_cho_viec.sql#L22)); `score_allowed` ([score.rs:19](../../crates/platform-web/src/tasks/score.rs#L19)) |
| C | **Trường tùy chỉnh hiện theo điều kiện** của một trường khác | `cond_field_id` + `cond_values` ([0006_tasks_full.sql:45](../../crates/platform-core/migrations/0006_tasks_full.sql#L45)); hàm `vis` duyệt chuỗi điều kiện ([service.rs:97](../../crates/platform-web/src/tasks/service.rs#L97)) |
| D | **Mã công việc người đọc được** (tiền tố cấu hình được) và tìm việc theo mã | `code_prefix` trong cấu hình ([ext.rs:62](../../crates/platform-web/src/tasks/ext.rs#L64)); `parse_code` trong bộ lọc tìm kiếm ([core.rs:127](../../crates/platform-web/src/tasks/core.rs#L133)). Base định danh việc bằng **id số trên URL** — ba bài hướng dẫn phải dạy cách copy id từ thanh địa chỉ |
| E | **Chỉ số tiến độ SPI + tỷ trọng theo giờ định mức** trong báo cáo tiến độ dự án | `progress_report` ([project.rs:932](../../crates/platform-web/src/tasks/project.rs#L932)); `weight_mode` equal/hours + ngưỡng `spi_warn` ([project.rs:397](../../crates/platform-web/src/tasks/project.rs#L397)) |
| F | **Báo cáo tải việc theo công suất ngày công** (số ngày làm việc × giờ/ngày, lọc theo phòng mình quản lý) | `hours_report` ([ext.rs:1552](../../crates/platform-web/src/tasks/ext.rs#L1556)); `hours_per_day` trong cấu hình. Base chỉ cộng tổng thời lượng định mức, không có mẫu số công suất |
| G | **Lịch làm việc / ngày nghỉ** dùng khi tính hạn việc lặp và khi đếm ngày công | `dates::Calendar::load` + `add_working_days` ([recurring.rs:128](../../crates/platform-web/src/tasks/recurring.rs#L128)); bảng ngày nghỉ ([0033_holidays.sql](../../crates/platform-core/migrations/0033_holidays.sql)). Base tính thẳng theo ngày lịch |
| H | **Mẫu dự án chứa CẢ CÔNG VIỆC** theo ngày lệch tương đối, kèm phụ thuộc và trường có điều kiện | `snapshot`/`instantiate` ([project.rs:1378](../../crates/platform-web/src/tasks/project.rs#L1378), [:1195](../../crates/platform-web/src/tasks/project.rs#L1195)); khóa snapshot có `start_offset`, `due_offset`, `pred_key`, `lag_days`, `cond_key`. Mẫu dự án của Base **không gồm công việc** (bài *"Cách tạo, chỉnh sửa, xóa dự án mẫu"*) |
| I | **Nối công việc với Kết quả then chốt nhiều–nhiều**, và KR tự tính tiến độ từ việc | `gl_kr_tasks` ([0012_goals.sql:35](../../crates/platform-core/migrations/0012_goals.sql#L35)). Base: một việc gắn **một** mục tiêu, và mục tiêu đó là milestone của dự án chứ không phải OKR bên Goal |
| J | **Chín phân hệ tự sinh việc thẳng trong tiến trình**, không phải dựng webhook từng cặp | `TaskService::create` + `NewTask` ([tasks.rs](../../crates/platform-web/src/tasks.rs)); `source_type` thực tế: `asset_move`, `automation`, `booking`, `chat_message`, `doc_incoming`, `meeting`, `onboarding`, `request`, `workflow`. Base phải cấu hình webhook cho từng cặp app (xem `API-CONG-KHAI-CUA-BASE.md`) |
| K | **Sửa thời điểm hoàn thành bắt buộc ghi lý do và lưu vết** | `task_completion_edits` ([0006_tasks_full.sql:93](../../crates/platform-core/migrations/0006_tasks_full.sql#L93)); `completed_at` ([ext.rs:247](../../crates/platform-web/src/tasks/ext.rs#L247)). Base cho cập nhật hàng loạt bằng Excel, không đòi lý do |
| L | **Khóa sửa kết quả sau khi hoàn thành** (chỉ quản lý dự án mở được) | `lock_result` + `locked_for` ([service.rs:280](../../crates/platform-web/src/tasks/service.rs#L278)) |
| M | **Bắt buộc có hạn / bắt buộc có mô tả**, đặt được ở cả cấp hệ thống lẫn cấp dự án | `require_due`, `require_description` ở `put_config` ([ext.rs:62](../../crates/platform-web/src/tasks/ext.rs#L64)) và ở `set_settings` ([project.rs:397](../../crates/platform-web/src/tasks/project.rs#L397)) |
| N | **Chặn xóa dự án còn việc đang chạy** thay vì chỉ cảnh báo | *"Dự án còn công việc đang thực hiện. Hãy đóng dự án thay vì xóa."* ([project.rs:218](../../crates/platform-web/src/tasks/project.rs#L219)). Base cho xóa với một popup đỏ đếm 6 giây, **không khôi phục được** |
| O | **Chế độ phụ thuộc `block`** — chặn hẳn việc bắt đầu/hoàn thành sai thứ tự | `dep_mode` = warn/**block** ([project.rs:398](../../crates/platform-web/src/tasks/project.rs#L398)); `enforce_order` trả 400 khi `block` ([service.rs:665](../../crates/platform-web/src/tasks/service.rs#L665)). Base chỉ ràng buộc **ngày**, không chặn thao tác |

---

## 5. Tôi tưởng là thiếu, kiểm lại thì KHÔNG

### 5.1 Bình luận trong công việc — tưởng CloneBase vắng hẳn tầng này

Giao việc cho phiên này ghi: *"bài đăng và bình luận trong việc (CloneBase VẮNG tầng này ở mọi phân hệ, đã
đo)"*. Định chép thẳng vào bảng khác biệt.

Kiểm lại thì **sai**. Danh sách `NATIVE` của lõi bình luận có đủ cả **`task`** lẫn **`task_project`**
([core_comments.rs:32](../../crates/platform-web/src/core_comments.rs#L32)), và `tasks.rs` cài hẳn hai sổ
thực thể `TaskEntity` + `TaskProjectEntity` với `can_view` / `can_comment` / `can_attach`, trong đó
`can_comment` của công việc = `can_view` (*"Thảo luận công việc: ai xem được thì trao đổi được"*) còn
`can_attach` siết về `can_work`. Bình luận có sửa/xóa theo người viết, có đếm, có @nhắc tên (phần gửi thông
báo do Node làm).

Cái thực sự thiếu hẹp hơn nhiều: **chủ đề thảo luận (topic) ở cấp dự án** — xem dòng 16 mục 4. Nếu lúc nãy
chép theo giao việc thì đã ghi sai một dòng, đúng kiểu lỗi mà bốn quy tắc đo sinh ra để chặn.

### 5.2 Công việc phụ thuộc — tưởng chỉ có bảng, không có logic

`task_dependencies` nằm trong migration "ngang bản Node", nên tôi đoán nó mới chỉ là chỗ lưu cạnh đồ thị,
còn ràng buộc thì chưa ai viết.

Đọc [service.rs:634–744](../../crates/platform-web/src/tasks/service.rs#L634) thì có đủ bốn phần: phát hiện
**vòng lặp** (BFS, cận 5000 nút), `enforce_order` kiểm đúng ngữ nghĩa bốn quan hệ lúc bắt đầu và lúc hoàn
thành (`FS`/`FF` đòi việc trước **xong**, `SS`/`SF` đòi việc trước **đã bắt đầu**), `date_violations` báo
ngày sai, `auto_shift` dời dây chuyền việc sau. Cả hai chế độ `warn` (ghi lịch sử + trả cảnh báo) và `block`
(chặn 400) đều có thật. Phần còn thiếu chỉ là **đơn vị giờ** và **chiều kéo sớm lại** (dòng 6 và 7 mục 4),
không phải cả tính năng.

### 5.3 Trường tùy chỉnh khi nhập Excel — tưởng phải nhập tay sau

Base tách hẳn hai bài: *"Nhập công việc từ file Excel"* và *"Cập nhật nội dung trường tùy chỉnh của công
việc bằng file excel"* (phải lấy `Mã công việc (ID)` từ URL rồi khớp lại). CloneBase chỉ có **một** tuyến
`POST /api/tasks/import`, nên tôi tưởng trường tùy chỉnh phải điền tay từng việc.

Đọc `import_template` ([ext.rs:1425](../../crates/platform-web/src/tasks/ext.rs#L1416)) thì tệp mẫu **tự sinh
thêm một cột cho mỗi trường tùy chỉnh của dự án** (bỏ kiểu `heading` và `file`), đánh dấu `(*)` nếu bắt
buộc, và sheet *Hướng dẫn* in luôn danh sách lựa chọn của từng trường `select`. Tức **công việc và trường
tùy chỉnh nhập chung một sheet, một lần** — việc mà Base cần hai lượt và một vòng lấy ID.

### 5.4 Việc con khi nhập Excel — tưởng chỉ một cấp như Base

Bài *"Nhập công việc con vào công việc cha có sẵn từ file excel"* của Base ghi rõ *"Chỉ tải lên được **1 cấp
công việc con**"*. CloneBase chỉ có một cột *"Việc cha"* nên tôi tưởng cũng vậy.

Thực tế cột đó nhận **tên một dòng khác trong cùng tệp hoặc mã một việc đã có**
([ext.rs:1269–1292](../../crates/platform-web/src/tasks/ext.rs#L1269)), và phần dựng thứ tự tạo đi ngược
chuỗi cha–con **tới 50 cấp** ([:1363](../../crates/platform-web/src/tasks/ext.rs#L1364)). Có cả **phát hiện
vòng lặp việc cha** ([:1296](../../crates/platform-web/src/tasks/ext.rs#L1295)) và **lan lỗi xuống việc
con** — dòng cha lỗi thì mọi dòng con báo *"Việc cha (dòng N) có lỗi"* ([:1308](../../crates/platform-web/src/tasks/ext.rs#L1314)).
Thêm `import/preview` xem trước trước khi ghi. Nhiều cấp hơn Base, lại không cần quy ước `#`/`##`.

### 5.5 Nhắc hạn và cảnh báo quá hạn — tưởng không có vì Node chạy

Chú thích đầu `tasks.rs` ghi *"Nhắc hạn, cảnh báo quá hạn, lịch việc lặp và bàn giao vẫn do tiến trình Node
chạy trên CSDL chung"*, nên tôi suýt xếp cả Reminders vào cột thiếu — y như lỗi đã mắc ở mục 5.5 của
`DOI-CHIEU-GOAL.md`.

Nhưng **trạng thái nhắc nằm ở Rust và Rust là bên quản nó**: `reminded_at` và `overdue_notified_at` là cột
của `tasks` ([0004_tasks.sql:30](../../crates/platform-core/migrations/0004_tasks.sql#L30)), và **mọi đường
đổi hạn đều xóa cờ nhắc** để chu kỳ nhắc chạy lại — sửa hạn ([core.rs:1018](../../crates/platform-web/src/tasks/core.rs#L1018)),
duyệt gia hạn ([:1051](../../crates/platform-web/src/tasks/core.rs#L1051)), dời hạn hàng loạt
([ext.rs:641](../../crates/platform-web/src/tasks/ext.rs#L641)), tự dời theo phụ thuộc
([service.rs:733](../../crates/platform-web/src/tasks/service.rs#L733)). Chỉ **việc chạy nền gửi nhắc** còn ở
Node. Đó là một mục chuyển giao, không phải một chức năng thiếu.

### 5.6 Ma trận Eisenhower — tưởng là thứ chỉ Base có trong báo cáo hệ thống

Bài *"Báo cáo hệ thống"* của Base khoe ma trận Eisenhower như một lát cắt riêng, và CloneBase không có màn
"báo cáo hệ thống" tương ứng, nên tôi định ghi là thiếu.

`GET /api/tasks/matrix` ([ext.rs:1218](../../crates/platform-web/src/tasks/ext.rs#L1519)) chia đúng bốn ô
theo `is_urgent` × `is_important`, **cộng thêm thứ Base không có**: 6 phạm vi
(`mine`/`assigned`/`team`/`dept`/`involved`/`all`) với kiểm quyền `all` phải có `tasks.view_all`, lọc theo
dự án và theo nhãn, kèm việc con. Cột `is_urgent`/`is_important` có sẵn từ
[0004_tasks.sql:32](../../crates/platform-core/migrations/0004_tasks.sql#L32).

---

## 6. Hai triết lý, không phải ai hơn ai

Wework là phân hệ cho thấy cái khuôn của Base **rõ nhất trong bảy phân hệ đã đo**:

- **Base**: khách tự dựng **môi trường** (dự án hay phòng ban, mỗi loại bốn dạng xem), tự dựng **cây tổ
  chức việc** (department → dự án → nhóm việc → việc → việc con 10 cấp → checklist → todo), tự dựng
  **trường** (13 kiểu, có **bảng và công thức kiểu Excel**), tự dựng **quy tắc** (bật/tắt phụ thuộc, review
  + SLA, thất bại + danh mục lý do, % hoàn thành, thời lượng định mức, và cả chục công tắc phân quyền cho
  từng dự án), tự dựng **báo cáo** (10 dashboard, tự chọn biểu đồ và dữ liệu), tự nối **luồng** (webhook
  theo cặp app + tạo đề xuất ngay trong việc). 93 bài hướng dẫn là hệ quả tất yếu của ngần ấy công tắc.
- **CloneBase**: một loại dự án, một bộ trạng thái, một luồng duyệt kết quả — nhưng là **đúng luồng giao
  việc của cơ quan**: giao → nhận → báo cáo kết quả → **duyệt Đạt/Không đạt** → **chấm điểm** → vào KPI; và
  khi lệch hạn thì có **đường xin gia hạn có người quyết**, không phải sửa lén thời hạn. Thứ Base để khách
  tự dựng thì CloneBase **đổ sẵn**: mã việc đọc được, lịch ngày nghỉ, công suất ngày công, SPI, mẫu dự án
  chứa cả công việc theo ngày lệch, chín phân hệ tự sinh việc không cần webhook.

Chỗ Base **mở** mà CloneBase **siết**: quyền. Base mặc định thành viên không thấy việc của nhau rồi cho
tick mở ra; CloneBase cho thành viên dự án thấy hết việc trong dự án và **không có công tắc nào để tắt**.
Đây là khác biệt cần quyết, không phải cần chép (dòng 11 mục 4).

Chỗ CloneBase **mở** mà Base **siết**: số việc con và độ sâu không có cận (dòng 22). Base chặn ở 100 việc
con / 10 cấp hiển thị vì đã va phải thực tế vận hành.

---

## 7. Việc tiếp

- [ ] **Thêm cận cho việc con**: số việc con một việc và độ sâu cây (mục 4 dòng 22) — hiện không giới hạn,
      `create_task` chỉ kiểm cha tồn tại và quyền.
- [ ] **Quyết về quyền xem trong dự án** (mục 4 dòng 11): có thêm công tắc *"thành viên xem được việc của
      nhau"* như Base không, hay giữ mặc định mở vì cơ quan làm việc công khai trong phòng. Đây là **quyết
      định nghiệp vụ**, không phải việc sửa mã.
- [ ] **Đơn vị giờ cho `lag_days`** (dòng 6) nếu Ban có việc ràng buộc trong ngày; và cân nhắc chiều **kéo
      sớm lại** của `auto_shift` (dòng 7).
- [ ] **Người đánh giá theo nhóm việc + SLA duyệt** (dòng 10) — hợp với việc theo giai đoạn của dự án đầu
      tư xây dựng.
- [ ] **Danh mục lý do hủy/thất bại** thay cho ghi chú tự do (dòng 9), để thống kê được nguyên nhân.
- [ ] **Người phụ trách mốc + nối việc vào mốc** (dòng 13) — mốc hiện chỉ là vạch trên Gantt.
- [ ] **Cột phụ thuộc trong tệp nhập Excel** (dòng 8): đã có `lag_days` trong mẫu dự án, thêm vào nhập Excel
      là việc nhỏ.
- [ ] **Chu kỳ lặp theo ngày và "ngày cuối cùng của tháng"** (dòng 5) — cơ quan có việc báo cáo ngày cuối
      tháng.
- [ ] **Nhân bản việc sang dự án khác** (dòng 18) — hiện phải `move` rồi tạo lại.
- [ ] Đo nốt theo `API-CONG-KHAI-CUA-BASE.md`: Inside, Meeting, Timeoff, Payroll, Checkin, E-Hiring,
      Service, Square, Booking, Onboard, Schedule, Overtime, Finance, CRM.
