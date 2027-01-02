# Bảng đối chiếu CUỐI — Base × Lark × CloneBase, và hướng đi rút ra từ nó

> Viết **29/12/2026** theo yêu cầu của HCTH: *"làm nghiên cứu lại cả base và lark, đưa ra 1 bảng
> đối chiếu cuối định hướng lại toàn bộ dự án theo hướng đó, sau đó bắt đầu sửa lại các phase
> hiện tại cho nó đi đúng hướng đó."*
>
> Tài liệu này **thay thế** mọi bảng "còn thiếu bao nhiêu %" trước đó và là **mốc đo duy nhất**
> từ nay. Những tài liệu `DOI-CHIEU-*` vẫn giữ giá trị như **bằng chứng**, không phải như đích đến.

---

## 0. Phạm vi — đọc trước, đừng tin con số nào mà không xem dòng này

| Nguồn | Đã đo | Cách đo |
|---|---|---|
| **Base** | **45/45 phân hệ** — 31 đo sâu, 14 khảo sát rồi kiểm lại bằng mã | API công khai + tài liệu hướng dẫn chính thức, **không** cạo dữ liệu tenant của Ban |
| **Lark** | bản đồ ứng dụng con + **7 nhóm đo sâu**: Approval, Attendance, Base/Bitable, OKR, **corehr (269 endpoint)**, **apaas (49)**, **performance (21)** | Khai báo SDK chính thức (`larksuite/node-sdk`), đếm theo cặp (phương thức, đường dẫn) duy nhất |
| **CloneBase** | 391 bảng, mã Rust | Đọc khai báo trong mã, **không** suy từ việc grep không thấy |

**Ba nhóm Lark đo thêm trong đợt này** (`corehr`, `apaas`, `performance`) là ba mục từng đứng
đầu danh sách "CHƯA ĐO" của [DOI-CHIEU-LARK.md](DOI-CHIEU-LARK.md) §9. Phương pháp đếm tái lập
**đúng** ba con số 269 / 49 / 21 đã ghi trước đó, nên số liệu cũ đáng tin.

**Đã đo bổ sung ngày 30/12/2026** (xem [DOI-CHIEU-LARK-CON-LAI.md](DOI-CHIEU-LARK-CON-LAI.md)): cả 9 nhóm
từng ghi *"CHƯA đo"* — **`hire` (182: `v1`=179 + `v2`=3)**, `im` (74), `vc` (113), `mail` (107),
`task` (80), `drive` (64), `sheets` (27), `docx` (19), `wiki` (16) — **đều đã đo**, cộng thêm
`bitable`+`base` (52) và 7 nhóm khác (`approval`, `okr`, `calendar`, `helpdesk`, `lingo`,
`minutes`, `search`, `application`) → tổng **19 nhóm = 980 endpoint**.

---

## 1. Phát hiện MỚI của đợt đo này — và nó sửa chính tài liệu Lark cũ

### 1.1 `corehr` KHÔNG thuần dựng sẵn như đã ghi

[DOI-CHIEU-LARK.md](DOI-CHIEU-LARK.md) §6.2 xếp toàn bộ bộ HR của Lark vào cột *"dựng sẵn"*,
**đo bằng số lượng endpoint**. Đọc khai báo thì khác:

| Dấu hiệu trong `corehr.ts` | Số lần |
|---|---|
| `custom_field` | **716** |
| `custom_api_name` | **238** |
| `object_api_name` | **38** |
| `formula` | **0** |

Và có hẳn **11 endpoint `custom_orgs`** với **CRUD đủ** (`POST` tạo, `PATCH` sửa, `POST`
`delete_org`, `POST` `update_rule`, `POST` `query`) — tức **cơ cấu tổ chức tùy chỉnh là năng lực
hạng nhất, quản được qua API**.

→ Sửa lại: **`corehr` là nghiệp vụ dựng sẵn CÓ gắn thêm lớp trường tùy chỉnh, không có công thức.**

### 1.2 Khuôn của Lark: API phơi DỮ LIỆU của khuôn, không phơi việc DỰNG khuôn

Đây là phát hiện nặng nhất của đợt này, và nó **nhất quán ở cả ba nhóm vừa đo**:

| Nhóm | Khái niệm khuôn có trong API | Có endpoint TẠO khuôn không |
|---|---|---|
| `corehr` | `custom_fields/query`, `custom_fields/get_by_param`, `custom_fields/list_object_api_name` | **KHÔNG** — cả ba đều `GET`, chỉ đọc |
| `performance` | `metric_libs`, `metric_templates`, `metric_fields`, `indicators`, `questions`, `review_templates` | **KHÔNG** — 21 endpoint gần như toàn `query`; chỉ 3 chỗ ghi, đều là `import`/`write` dữ liệu |
| `apaas` | `objects/:id/records` (CRUD đủ), `oql_query`, `functions/:id/invoke`, `flows/:id/execute`, `record_permissions` | **KHÔNG** — không một endpoint nào tạo object hay tạo trường |

§9 của tài liệu Lark cũ đã tự cảnh báo: *"Mọi kết luận về 'dựng ở hậu đài' là suy ra từ API,
không phải nhìn thấy"*. **Đợt này nâng suy luận đó thành bằng chứng**: sự **vắng mặt có hệ thống**
của endpoint tạo lược đồ, ở ba nhóm độc lập nhau, không thể là ngẫu nhiên.

> **Lark bán khuôn, nhưng giữ việc dựng khuôn trong bảng quản trị của mình. API chỉ cho chạy trên
> khuôn đã dựng.**

> ⚠️ **Câu trên đã được SỬA sau khi đo đủ 19 nhóm (980 endpoint, 30/12/2026).** Nó **không đúng đồng loạt
> trên toàn Lark**. Xem [DOI-CHIEU-LARK-CON-LAI.md](DOI-CHIEU-LARK-CON-LAI.md) §1: có **ba** chỗ
> Lark cho dựng khuôn qua API — `task/v2/custom_fields` (`POST` tạo trường, cả kiểu lẫn lựa chọn),
> `vc/v1/reserve_configs/:id/form` (`PATCH` dựng biểu mẫu **có điều kiện hiển thị**), và
> `hire/v1/eco_account_custom_fields` (tạo trường cho đối tác ngoài).
>
> **Quy luật thật là theo mục đích, không phải cấm tuyệt đối:**
> - **Đóng (chỉ `GET`)** — lược đồ lõi chạm nhân sự / tổ chức / low-code: `corehr`, `performance`,
>   `apaas`, và 11 endpoint lược đồ nội bộ của `hire`.
> - **Mở (CRUD)** — cấu hình công việc gọn nhẹ và trường bắt tay với bên ngoài.
>
> **SỬA TIẾP, chiều 30/12 — câu "phần Lark mở đều là phần rẻ" cũng không đúng hết.**
> Đo sâu `bitable` (xem [DOI-CHIEU-LARK-CON-LAI.md](DOI-CHIEU-LARK-CON-LAI.md) §2.9): **24/52 endpoint
> (46,2%) là dựng khuôn** — tạo bảng, tạo **24 loại trường kể cả công thức và liên kết hai chiều**,
> tạo dạng xem, phân quyền dòng/cột lồng nhau. Đó **không phải phần rẻ**, và nó là **đối thủ trực
> tiếp của phân hệ `tables`** của ta.
>
> **Đường chia tổng thể vẫn đứng**, và bây giờ nói được chính xác hơn: Lark mở khuôn cho **sản phẩm
> bảng dữ liệu low-code đứng riêng**, nhưng lược đồ **nhân sự / tổ chức / đánh giá / quản trị đa cơ quan**
> thì khoá kín **100%**. Và Base — đo 176 endpoint công khai — khoá **toàn bộ**, kể cả bảng dữ liệu.
>
> **Vậy kết luận cuối cùng không đổi, nhưng lý do thì đổi:** không phải "không ai bán việc dựng
> khuôn", mà là **không ai bán khuôn cho phần tổ chức — vai trò — đa cơ quan**, là đúng phần HCTH cần
> (Y1–Y4). Riêng `tables` thì ta **có đối thủ thật**, và danh sách ta còn thiếu so với `bitable` đã được
> liệt kê cụ thể ở tài liệu trên.

### 1.3 `performance` xác nhận mô hình KPI của ta là đúng hướng

`performance` có `scoring_type: "score_manually" | "score_by_formula"`, kèm
`scoring_formula { formula_id, formula_name, formula_details }`, `metric_weight_method:
"weight" | "formula"`, và `custom_metric_config { default_formula_id }`.

Tức **công thức là khái niệm hạng nhất, tham chiếu bằng `formula_id`, soạn ở bảng quản trị, API
chỉ đọc.** Đúng y mô hình `kpi` của CloneBase: bộ quy chế mặc định nằm trong mã
(`kpi.rs:145` `include_str!("kpi_data.json")`), ghi đè lúc chạy qua `settings['kpi.ext_config']`
(`kpi/annual.rs:125`).

### 1.4 `apaas` có `record_permissions` — thứ ta đã coi là lệnh thường trực

`apaas` phơi `record_permissions/:id/member/batch_create_authorization` và
`batch_remove_authorization`: **phân quyền tới từng BẢN GHI** như một nguyên hàm của nền tảng.

Đây đúng là lệnh thường trực số 2 của CloneBase — *"kiểm quyền 2 lớp ở backend (per-request +
per-object)"*. **Nền tảng low-code của Lark coi đó là nguyên hàm, không phải tính năng thêm.**

---

## 2. BẢNG ĐỐI CHIẾU CUỐI — ba sản phẩm, một trục

Trục đúng **không phải** "ai nhiều tính năng hơn", mà là **chỗ nào dựng sẵn, chỗ nào làm khuôn**.

### 2.1 Đường chia của từng sản phẩm

| | **Base.vn** | **Lark** | **CloneBase hiện nay** |
|---|---|---|---|
| **Triết lý** | Khuôn **xuyên suốt** | **Chia đôi** theo một đường rõ | Dựng sẵn **gần như xuyên suốt** |
| Dựng sẵn ở đâu | Gần như không | Nghiệp vụ **giống nhau với mọi khách**: chấm công, lương, OKR, nhân sự, đánh giá | Gần như mọi nơi |
| Làm khuôn ở đâu | Gần như mọi nơi: trường tùy chỉnh + **300 hàm công thức** + kéo thả quy trình | Chỗ **hình dạng dữ liệu khác nhau giữa khách**: Base/Bitable, biểu mẫu duyệt, aPaaS | `tables` (20 loại cột), `requests`, `payroll` (động cơ công thức 810 dòng), `workflow` |
| Việc dựng khuôn nằm ở | Giao diện khách tự làm | **Bảng quản trị của Lark — API không cho** (§1.2) | Giao diện quản trị của ta |
| Khách mở lên thấy gì | **Trống**, phải cấu hình | Nghiệp vụ chạy ngay + chỗ cần thì tự thêm trường | **Chạy được ngay, đúng quy định VN** |
| Đa tổ chức | Không nói tới trong tài liệu nền tảng | **Tenant** tách tuyệt đối; nối bằng **Trusted Party** | **Không có gì** — 391 bảng, **0** bảng tenant/org, **0** cột `org_id` |
| Admin trên nhiều tổ chức | — | **KHÔNG CÓ.** 10 cơ quan = 10 bảng điều khiển rời | Admin **phẳng một cấp** (`admin.rs:454`) |

> ### Bằng chứng mạnh nhất cả kho cho "Base là cái khuôn"
>
> Không nằm ở số loại trường hay số hàm công thức, mà ở **hình dạng dữ liệu API trả về**.
> Ví dụ phản hồi **chính thức** của `v1/daypoint/list` (Base Schedule) có khối `computed` /
> `finalized` với các khoá: `lich_tps` · `lich_bep` · `phu_cap_com` · `congthucte` · `ngayf_nhe`…
>
> Đó **không phải tên trường của Base**. Đó là **biến do chính khách hàng tự đặt khi viết công
> thức** — viết không dấu, theo thói quen gõ của người Việt. Nghĩa là:
>
> **Hình dạng dữ liệu mà API Base trả về phụ thuộc vào việc khách đã viết công thức gì.** Một cái
> khuôn thì mới như thế; một sản phẩm dựng sẵn thì API phải trả về đúng một bộ khoá cố định.
>
> Nguồn: [DOI-CHIEU-SCHEDULE.md](DOI-CHIEU-SCHEDULE.md) §74–78 (phiên đo Schedule tìm ra).

### 2.2 Bốn yêu cầu của HCTH, đối chiếu cả ba

Y1–Y4 lấy nguyên từ [QUYET-DINH-DA-DON-VI.md](QUYET-DINH-DA-DON-VI.md).

| | Yêu cầu | Base | Lark | CloneBase |
|---|---|---|---|---|
| **Y1** | Admin tổng cả hệ thống | — | **Không có** giữa các tenant | Chưa có |
| **Y2** | Admin tổng phân cấp admin từng cơ quan | — | **Không có** giữa các tenant; trong một tenant thì có `parent role` + `management_scope` | Chưa có; **API vai trò đã có**, thiếu `parent_role_id` + phạm vi |
| **Y3** | Admin tổng quyết cơ quan dùng ứng dụng nào | — | Trong một tenant: app availability, **có cả danh sách cho phép và chặn, chặn thắng cho phép** | **0 kết quả** — chưa có khái niệm |
| **Y4** | Admin cơ quan không thấy cơ quan khác | — | Tenant cho **miễn phí**; trong một tenant thì phải tin vào `management_scope` | Chưa có |

> **Kết luận trục của cả đợt reverse engineering: không sản phẩm nào trên thị trường bán đúng thứ
> HCTH mô tả.** Lark cho *cách B* bên trong một tenant, cho *cách C* bằng nhiều tenant, và **không
> cho cả hai cùng lúc** — không có cây tổ chức, không có tổ chức mẹ, không có admin đứng trên nhiều
> tenant (nguồn dẫn trong [DOI-CHIEU-LARK.md](DOI-CHIEU-LARK.md) §7.1).
>
> Mặt phẳng điều khiển mà HCTH đặt ra **chính là chỗ CloneBase đi xa hơn cả Base lẫn Lark**. Đó vừa
> là rào chắn lớn nhất, vừa là thứ duy nhất không ai sao chép được.

### 2.3 Chỗ ta ĐANG dựng sẵn mà đáng lẽ phải làm khuôn

Áp đường chia của Lark (§2.1) vào CloneBase:

| Thứ | Cơ quan A và B có khác nhau không | Phải là | Hiện là |
|---|---|---|---|
| Ngạch · bậc · hệ số · mẫu 2C-BNV · độ khẩn/mật · cách cấp số công văn | **Không** — cùng nghị định | **Dựng sẵn** | ✅ Dựng sẵn — **đúng** |
| Nghiệp vụ `citizen`, `gpmb`, `ipm`, `docs` | **Không** — cùng luật | **Dựng sẵn** | ✅ Dựng sẵn — **đúng** |
| Quy chế KPI, thang điểm, ngưỡng xếp loại | **Có** — mỗi cơ quan một quy chế | **Khuôn** | ⚠️ Mặc định trong mã + ghi đè `kpi.ext_config` — **đúng khuôn, nhưng chỉ 1 phân hệ** |
| Danh mục địa bàn, cơ cấu phòng ban, tên chức danh | **Có** | **Khuôn** | ✅ **Khuôn** — *đo lại 02/01/2027:* cơ quan mới tự khai phòng ban, chức danh (`POST /api/admin/departments`, `/positions`); bộ kiểm `tao-co-quan` chứng minh cơ quan mới KHÔNG mang dữ liệu cơ quan cũ. Ghi chú cũ SAI. |
| Bộ mẫu quy trình, loại đề xuất, loại văn bản | **Có** | **Khuôn** | ⚠️ Có trình dựng, nhưng dữ liệu nạp sẵn là của Ban |
| Phân quyền mức dòng / mức cột của `tables` | **Có** | **Khuôn** | ✅ **Đã có** — `/api/tables/{id}/row-rules` và `col-rules` (`tables_http.rs:62`), có bộ kiểm riêng `tables-quyen` (78 phép). Ghi chú cũ SAI. |
| Nhãn giao diện (ngôn ngữ) | Chỉ khác khi bán ra nước ngoài | Khuôn (nếu bán ra ngoài) | ⏸️ **KHÔNG LÀM** — cắm cứng tiếng Việt là CỐ Ý: phần mềm dùng cho cơ quan nhà nước Việt Nam, thuật ngữ hành chính (“viên chức”, “quy chế”, “trình ký”) không có bản dịch giữ đúng nghĩa pháp lý. Chỉ làm khi thật sự bán ra nước ngoài. |

---

## 3. Phát hiện quyết định hướng đi: **ta đã có đúng khuôn, mới nhân ra 2/29 phân hệ**

Đo bằng mã ngày 29/12:

| Đo | Kết quả |
|---|---|
| Phân hệ có `default_config()` | **2** — `citizen/consts.rs`, `kpi/annual.rs` |
| Tệp dùng `deep_merge` | **1** — `kpi/annual.rs:55`, hàm **riêng tư**, không chia sẻ |
| Khoá thiết lập dạng cây cấu hình | **2** — `citizen.config`, `kpi.ext_config` |
| Thiết lập `org.*` (thương hiệu cơ quan) | **13 khoá, dùng 77 chỗ** — gồm cả `org.doc_symbol`, `org.director_user_id` |

**Và đây là chỗ sửa một khẳng định cũ.** [CAI-BAN-DA-DON-VI.md](CAI-BAN-DA-DON-VI.md) ghi
`citizen/consts.rs` là **đóng cứng thật, phải sửa**. Đọc mã thì **không phải**:
`citizen/mod.rs:736` — *"Cấu hình đã gộp mặc định + `settings['citizen.config']`"*. Tức chuỗi
"Bình Quới" ở `consts.rs:156` là **giá trị mặc định ghi đè được**, y như `kpi`. Cơ quan khác chỉ
cần ghi `citizen.config`.

> **Hệ quả lớn nhất của cả tài liệu này:**
>
> CloneBase **không sai kiến trúc và không thiếu khuôn**. Nó đã có đúng khuôn mà cả Base lẫn Lark
> dùng — **mặc định dựng sẵn + ghi đè lúc chạy** — và đã chứng minh khuôn ấy chạy được **hai lần
> độc lập** (`kpi`, `citizen`). Việc còn lại **không phải phát minh**, mà là **nhân khuôn đó ra
> 27 phân hệ còn lại và nâng `deep_merge` lên tầng lõi dùng chung**.
>
> Cộng với **cách C** (mỗi cơ quan một CSDL) đã chốt: mỗi cơ quan có bảng `settings` riêng, nên
> **cấu hình theo từng cơ quan tự khắc có, không phải làm thêm gì**. Hai quyết định này khớp nhau
> đến mức gần như miễn phí.

---

## 4. Hướng đi của toàn dự án, viết lại theo bảng trên

Trước đây đích là *"bằng Base/Lark về tính năng"*. Đích đó **sai**, vì §2.1 cho thấy ba sản phẩm
không nằm trên cùng một thước. Đích mới:

> **CloneBase = nghiệp vụ nhà nước Việt Nam dựng sẵn (thứ Base không có, Lark không có bản Việt),
> đặt trên một nền đa cơ quan có admin tổng phân cấp (thứ cả Base lẫn Lark đều không bán).**

Ba trụ, theo đúng thứ tự phụ thuộc:

| Trụ | Nội dung | Vì sao đứng ở vị trí này |
|---|---|---|
| **T1. Chân bàn** | Nền đa cơ quan: ~~sổ đăng ký ứng dụng~~ (**đã có sẵn**, xem §7) → quyền dùng ứng dụng (tách khỏi quyền đọc dữ liệu, có cả danh sách cho phép và chặn) → mặt phẳng điều khiển → bộ định tuyến theo tên miền → quy trình tạo cơ quan mới | Không có T1 thì **không bán được cho cơ quan thứ hai**, bất kể có bao nhiêu tính năng. Đây là rào chắn thật, và là chỗ đi xa hơn Lark |
| **T2. Nhân khuôn** | Đưa `default_config()` + `deep_merge` lên tầng lõi, rồi nhân ra các phân hệ có cấu hình theo cơ quan; phân quyền mức dòng/cột cho `tables`; `parent_role_id` + phạm vi quản lý cho vai trò | Khuôn đã chứng minh 2 lần. Nhân ra là việc **cơ học, rủi ro thấp**, và T1 làm nó thành cấu hình-theo-cơ-quan miễn phí |
| **T3. Bù độ sâu** | Những mục còn thiếu thật trong các `DOI-CHIEU-*`: sổ tiền cho Expense, lương theo giờ, đổi cha cho ngân hàng câu hỏi, cổng duyệt bài tri thức, chu kỳ kiểm kê… | Đây là thứ **lâu nay bị coi là việc chính**. Thực ra nó là việc **sau cùng**: nó làm sản phẩm dày hơn cho khách đã có, không mở thêm được khách mới |

**Điều đổi so với mọi kế hoạch trước:** T3 bị **hạ xuống cuối**. Mọi tài liệu phase hiện tại đều
đang xếp T3 lên đầu.

---

## 5. Thứ KHÔNG đổi

- **Cột cứng cho phần luật đã quy định là ĐIỂM MẠNH, không phải điểm yếu** khi bán cho cơ quan nhà
  nước Việt Nam — mọi cơ quan cùng một nghị định. Lark cũng chọn dựng sẵn ở đúng chỗ đó.
- **Kiểm quyền 2 lớp ở backend.** `apaas` của Lark coi `record_permissions` là nguyên hàm — ta đang
  làm đúng, và còn ghi thành lệnh thường trực.
- **Không chép 22 quy trình của Ban thành dữ liệu cứng.** Dựng động cơ, lấy 22 quy trình làm dữ
  liệu đầu tiên chạy trên đó.
- **`payroll` là khuôn mẫu tốt nhất trong kho** cho cả ba trụ: khuôn (mẫu + cột tự đặt + công thức
  + hằng số + nguồn) **với phần luật đã lắp sẵn vào khuôn**. Nhân rộng mô hình này, đừng mở hết ra
  cho giống Base.

---

## 6. Cách đo lại các con số của tài liệu này

```bash
# Lark: tai khai bao SDK chinh thuc roi dem cap (phuong thuc, duong dan) duy nhat
curl -o corehr.ts https://raw.githubusercontent.com/larksuite/node-sdk/main/code-gen/projects/corehr.ts
# khop: ${this.domain}/open-apis/...`  ...  method: "POST"

# CloneBase: nen da co quan
grep -rhoiP 'CREATE TABLE (IF NOT EXISTS )?\K\w+' platform-core/migrations/*.sql | sort -u | wc -l     # 391
grep -rioP '\b(tenant_id|org_id|agency_id)\b' --include=*.sql --include=*.rs . | wc -l                  # 0

# CloneBase: khuon mac dinh + ghi de
grep -rln 'fn default_config' crates/platform-web/src     # 2
grep -rln 'deep_merge'        crates/platform-web/src     # 1
```

---

## 7. Kiểm trước khi dựng — A1 hoá ra đã có sẵn

Viết xong §4, tôi bắt tay việc đầu tiên (A1 — sổ đăng ký ứng dụng) và **đọc mã trước**. Nó đã có:

| Thứ A1 cần | Đã có ở đâu |
|---|---|
| Mã + tên từng phân hệ | `admin.rs:44` `pub(crate) const MODULES: &[(&str, &str)]` — **29 mục** |
| Phơi ra cho giao diện | `admin/platform.rs:111` — JSON kèm `icon`, `guest_allowed`, `handover` |
| **Nhóm quyền của từng phân hệ** | Bảng `permissions` **đã có cột `module`** (`0001_node_core.sql:20`); `seed_perms` mỗi phân hệ ghi thật (ví dụ `attendance.rs:59`: `module = 'attendance'`) |

→ **Việc thật của A1 là 0. Phase A bắt đầu từ A2.** Đã sửa trong
[PHAN-TICH-PHASE-TIEP-THEO.md](PHAN-TICH-PHASE-TIEP-THEO.md) §4 và
[`HANG-DOI.md`](../song-song/HANG-DOI.md).

Lần thứ **bảy** trong hai ngày một thứ đang chạy suýt bị ghi thành thứ phải dựng. Khác sáu lần
trước ở chỗ: **bắt được trước khi viết dòng mã nào**. Quy tắc có tác dụng thật, nhưng chỉ khi nó
được chạy **trước** bàn phím chứ không phải sau.

**Và nó cũng cho A2 một dữ kiện:** `users.allowed_modules` đã tồn tại nhưng **chỉ cho tài khoản
khách** (`account.rs:974` → `rbac::guest_allowed_modules`), **chưa có chốt chặn ở tầng tuyến** cho
người dùng thường. Với cách C, *"cơ quan này được dùng ứng dụng nào"* là **một khoá `settings`
trong chính CSDL cơ quan đó**, không phải cột trên bảng — và **để trống = bật tất cả**, nên thêm
nó **không đổi hành vi** và cổng đối chiếu vẫn xanh.
