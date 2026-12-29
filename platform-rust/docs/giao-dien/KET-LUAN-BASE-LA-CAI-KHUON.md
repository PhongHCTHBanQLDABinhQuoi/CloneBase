# Kết luận của cả đợt reverse engineering: Base là CÁI KHUÔN, không phải bộ tính năng

Viết 29/12/2026, sau khi đo 7 API công khai và đọc tài liệu hướng dẫn sử dụng của Base.
Tài liệu này **sửa** `DOI-CHIEU-API-HRM.md` và là **kết luận chung** cho cả nhóm
`DOI-CHIEU-*`.

## HCTH nói đúng ngay hôm đầu, tôi mất hai ngày mới đo ra

> *"workflow các quy trình bạn thấy và biết thì là xây trên các quy trình chúng tôi viết ra
> nhưng còn về đúng workflow của base nó chỉ là nơi cho các phần để tôi kéo thả, làm ra các
> quy trình đó chứ ban đầu thì các quy trình đó không có"*

Đúng với Workflow. Rồi tôi đo thêm và thấy **đúng với cả Office, cả HRM, cả Table**. Có lẽ
đúng với cả 29 phân hệ.

## Bằng chứng ở ba phân hệ

| Phân hệ | Base | CloneBase |
|---|---|---|
| **Workflow** | Người dùng **kéo thả** dựng quy trình; ban đầu không có quy trình nào | Quy trình dựng sẵn theo nghiệp vụ Ban |
| **Office** | *"Thêm **trường dữ liệu tùy chỉnh** trong từng loại văn bản"*; mã văn bản là **khuôn mẫu** `{counter}/{month}/{year}` người dùng tự viết | `urgency`, `secrecy`, `pages`, `channel` là **cột CSDL**; ký hiệu dựng từ `abbr`+`suffix`+`dept_in_symbol` |
| **HRM** | *"Thành phần lương dạng **công thức**"* — **300 hàm kiểu Excel** (SUM, MIN/MAX, IF, IF(AND), DATE…) trên **trường tùy chỉnh**, gõ `$` ra danh sách biến: `$employee_highest_education`, `$employee_num_dependant`, `$employee_position`, `$employee_official_date`… | `rank_code`, `salary_step`, `salary_coef`, `raise_cycle_months`, `seniority_pct` là **cột CSDL** |

## Hai chỗ tôi kết luận sai, và sai cùng một kiểu

### Sai 1 — "Base Office không có trình ký, không có sổ"

Base **có**: duyệt lần lượt, SLA người duyệt, xoá tạm/xoá vĩnh viễn, cây thư mục phân quyền,
liên kết văn bản, gửi email ra ngoài, in theo mẫu. Và **có thứ ta không có**: theo dõi vị trí
lưu **bản cứng** (Văn phòng → Kho lưu trữ → Sổ lưu trữ).
→ đã sửa ở `DOI-CHIEU-SAN-PHAM-OFFICE.md`.

### Sai 2 — "Hai hệ lương khác nhau, Base không có ngạch/bậc/hệ số"

Base **không có hệ lương cố định nào cả**. Base có **động cơ công thức**. Một cơ quan nhà
nước hoàn toàn có thể tạo trường tùy chỉnh `ngạch`, `bậc`, `hệ số` rồi viết
`$hệ_số * $lương_cơ_sở`.

Và tôi ghi `hrm_decisions` là "Base không có gì tương đương" — sai: Base có **Phát triển sự
nghiệp** với quyết định nghỉ việc, quyết định nhân sự, **quyết định tăng lương**, quyết định
thôi việc, kèm **mẫu in** và **SLA duyệt quyết định**.

**Cả hai lần sai đều cùng một kiểu**: tôi tìm *trường dữ liệu* ở nơi Base đặt *công cụ dựng
trường dữ liệu*. Đếm cột thì không bao giờ thấy được cái khuôn.

## Vậy so sánh ĐÚNG là gì

Không phải "ai nhiều tính năng hơn". Là **hai triết lý sản phẩm**:

| | Base | CloneBase |
|---|---|---|
| Bán cái gì | **Công cụ dựng** | **Nghiệp vụ dựng sẵn** |
| Khách mở lên thấy gì | Trống, phải cấu hình | Dùng được ngay, đúng quy định |
| Trường mới | Khách tự thêm | **Chờ sửa mã** |
| Chuẩn hoá | Mỗi khách một kiểu | Giống nhau, **báo cáo tổng hợp được** |
| Kiểm quyền | Theo bảng/loại khách tự dựng | **Per-object ở backend, admin không vượt** |
| Đúng luật VN | Khách tự chịu | **Dựng theo nghị định** |

## Hệ quả cho câu hỏi của HCTH: bán cho cơ quan khác

Mọi cơ quan nhà nước Việt Nam dùng **cùng một** hệ ngạch–bậc–hệ số, **cùng một** mẫu
2C-BNV, **cùng một** quy định về độ khẩn/độ mật, **cùng một** cách cấp số công văn — vì đều
theo nghị định của Chính phủ.

**Nên cột cứng KHÔNG phải điểm yếu khi bán cho cơ quan nhà nước — nó là điểm mạnh.**
Cơ quan mới cài lên là dùng được, không phải thuê người dựng ngạch/bậc như trên Base.

Điểm yếu chỉ hiện ra ở hai chỗ:

1. **Bán cho doanh nghiệp** — họ cần hệ lương khác hẳn. Lúc đó phải có đường công thức.
2. **Cơ quan cần trường ta chưa có** — họ phải chờ ta sửa mã.

Nên "cái bàn đa năng" **không phải là thêm cho đủ trường**. Là:

> **Giữ cột cứng cho phần luật đã quy định. Mở đường tự thêm cho phần còn lại.**

CloneBase đã có đường đó ở hai nơi: `hrm_custom_fields` + `hrm_custom_values`, và
`tbl_columns` (12 kiểu cột, nhiều hơn 6 kiểu của Base Table). **Chưa có** ở văn bản, quy
trình, đề xuất. **Chưa kiểm** — không đoán.

## Việc còn lại, theo thứ tự tôi cho là đúng

1. **Trường tùy chỉnh theo loại** cho văn bản / đề xuất / quy trình — mở đường tự thêm.
2. ~~**Tầng bài đăng + bình luận** — vắng ở mọi phân hệ, Base có ở cả Workflow lẫn Request.~~
   **ĐÃ CÓ SẴN — mục này SAI HOÀN TOÀN, xem [DOI-CHIEU-INSIDE.md](DOI-CHIEU-INSIDE.md).**
   Bảng `comments` **đa hình** (`entity`, `entity_id`) có từ **migration `0003`**, phục vụ bởi
   `core_comments.rs` (395 dòng) qua `/api/comments` + `/api/comments/{id}` — đủ CRUD, quyền 2 lớp.
   Danh sách `NATIVE` (`core_comments.rs:28`) cho **31 loại thực thể** bình luận được, **gồm cả
   `workflow_job` và `request`** — đúng hai thứ tôi bảo là thiếu.
   **Vì sao sai:** `grep wf_posts|wf_comments` → 0, rồi kết luận. Nhưng bình luận phiếu quy trình
   không nằm trong bảng `wf_*`, nó nằm trong `comments` với `entity = 'workflow_job'`.
   **Tìm sai tên rồi kết luận là không có.** Việc thật còn lại chỉ là: kiểm xem **giao diện**
   Quy trình / Đề xuất đã gọi `/api/comments` chưa — không phải dựng tầng mới.
3. **Hai hành động nối phân hệ** (tạo phiếu quy trình, tạo đề xuất) — 4/17 → 9/17 cặp.
4. **Đề xuất "direct"** — dùng được khi chưa cấu hình loại nào.
5. ~~Động cơ công thức cho lương (chỉ cần khi bán ra ngoài ngành).~~
   **ĐÃ CÓ SẴN — mục này SAI, xem [DOI-CHIEU-PAYROLL.md](DOI-CHIEU-PAYROLL.md).**
   `payroll/formula.rs` là **810 dòng**, có `tokenize` → `parse` → `evaluate` đầy đủ (AST thật),
   **19 tên hàm** cả tiếng Anh lẫn tiếng Việt (`TONG`, `NEU`, `VA`, `LAMTRONLEN`…) và riêng
   **`THUE_TNCN`** nhận bảng bậc thuế; `pr_columns.formula` cho người dùng tự đặt công thức từng cột;
   `src.rs` nối sẵn hệ số, bậc, phụ cấp chức vụ, thâm niên vượt khung làm nguồn.
   **Lần thứ BA trong ngày tôi viết "ta thiếu X" rồi phải rút lại, vẫn cùng một kiểu lỗi**: kết luận
   từ việc *không tìm thấy*, thay vì đọc khai báo.
   Và `payroll` hóa ra là **ví dụ tốt nhất trong cả kho** cho "cái bàn đa năng": khuôn (mẫu + cột tự
   đặt + công thức + hằng số + nguồn), **với phần luật đã quy định lắp sẵn vào khuôn**. Hướng đi
   không phải "mở hết ra cho giống Base", mà là **nhân rộng mô hình của `payroll` sang phân hệ khác**.

## Bằng chứng dứt điểm, tìm ra sau cùng (29/12, phiên đo Schedule)

Mọi bằng chứng ở trên đều là *"Base cho khách tự thêm trường / tự viết công thức"*. Có một bằng
chứng mạnh hơn hẳn, vì nó không nằm ở tính năng mà nằm ở **hình dạng dữ liệu API trả về**.

Ví dụ phản hồi **chính thức** của `v1/daypoint/list` có khối `computed` / `finalized` với các khoá:

```
lich_tps · lich_bep · cadem · ngay_le · phu_cap_com · quan_ly · nghi_le · congthucte
```

`lich_tps`, `lich_bep` (lịch bếp), `phu_cap_com` (phụ cấp cơm), `congthucte` **không phải tên
trường của Base** — chúng là **biến do chính khách hàng đặt khi viết công thức**, gõ không dấu
theo thói quen người Việt.

> **Hình dạng dữ liệu mà API Base trả về phụ thuộc vào việc khách đã viết công thức gì.**

Một sản phẩm dựng sẵn thì API trả về đúng một bộ khoá cố định. Chỉ cái khuôn mới trả về khoá do
khách đặt. Nguồn: [DOI-CHIEU-SCHEDULE.md](DOI-CHIEU-SCHEDULE.md) §74–78.

## Quy tắc đo thứ 5 — do phiên đo Schedule rút ra, ghi vào đây theo đề nghị của phiên đó

> **Bảng "ta có mà họ không có" là chỗ dễ sai nhất trong một tài liệu đối chiếu.** Mỗi dòng phải
> dẫn được **bài hướng dẫn hoặc endpoint** chứng minh rằng họ *không* có. Dẫn không được thì **bỏ
> vế "họ không"**, chỉ giữ vế "ta có".

Phiên đó tự bắt mình một dòng như vậy: ghi *"ta có `night_hours` tách riêng giờ làm đêm, Base
không nhắc"* — nhưng Base Schedule **làm được** bằng đường khác (khung giờ làm thêm khai được cờ
ca qua đêm, mỗi khung mang hệ số riêng cho ngày thường / nghỉ / lễ). Vế đứng vững hẹp hơn nhiều:
mốc 22:00–06:00 của ta là **thiết lập mang nghĩa luật** (`night_start`/`night_end`, phụ cấp đêm
30 %, thêm 20 % khi làm thêm ban đêm vào ngày làm thêm) — **Base không gợi ý con số nào**.

**Hai quy tắc này là hai mặt của một đồng xu**, và cả hai đều sinh ra từ lỗi thật trong ngày:

| | Sai khi | Ví dụ |
|---|---|---|
| Quy tắc 3 | `grep` một **cột** rồi kết luận về **ta** | "`att_*` không có phân ca" — trong khi `att_shifts` là một **bảng** |
| Quy tắc 5 | đo **một app** rồi kết luận về **họ** | "Base không có giờ làm đêm" — trong khi nó nằm ở app Schedule |

## Cách làm, viết lại cho rõ

1. Đo **API** để biết hợp đồng dữ liệu.
2. Đọc **tài liệu hướng dẫn** trước khi kết luận về sản phẩm.
3. Đọc **mã CloneBase** (migration, hằng số) trước khi viết "ta thiếu X".
4. Tìm **công cụ dựng**, không chỉ tìm trường. Base đặt sức mạnh ở chỗ cấu hình.

Hai ngày qua: **mười lần** suýt ghi thứ đã có thành thứ thiếu (bắt được trước khi ghi), và
**hai lần** ghi sai rồi phải sửa (Office, HRM). Cả mười hai lần đều do đếm thay vì đọc.
