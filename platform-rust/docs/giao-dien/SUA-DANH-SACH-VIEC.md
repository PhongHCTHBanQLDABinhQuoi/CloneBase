# Sửa danh sách việc: mục số 1 tôi vừa đề xuất ĐÃ LÀM XONG RỒI

Đo 29/12/2026, ngay sau khi viết `KET-LUAN-BASE-LA-CAI-KHUON.md`.

## Chuyện vừa xảy ra

Trong kết luận tôi viết: *"CloneBase đã có đường [trường tùy chỉnh] ở `hrm_custom_fields` và
`tbl_columns`. **Chưa có** ở văn bản, quy trình, đề xuất. **Chưa kiểm** — không đoán."*

Rồi tôi xếp nó làm **việc số 1** trong danh sách đưa HCTH chọn.

Sau đó tôi kiểm — theo đúng quy tắc tôi vừa viết ở chính tài liệu đó: *"đọc mã CloneBase
trước khi viết 'ta thiếu X'"*.

**Cả ba đều đã có.** Nếu HCTH chọn mục 1 thì tôi đã đi làm lại thứ đã xong.

## Bằng chứng

| Phân hệ | Có gì | Nguồn |
|---|---|---|
| **Đề xuất** | `req_types.fields TEXT NOT NULL DEFAULT '[]'` — định nghĩa trường **theo từng loại đề xuất** | `0005_requests.sql:13` |
| **Quy trình** | `field_types()` — **20 kiểu trường** | `workflow/fields.rs:12` |
| **Văn bản** | bảng `doc_custom_fields`; hàm `field_list(kind, type_code)` và `norm_custom(kind, type_code, input)`; tuyến `/api/docs/custom-fields` + `/{tid}`; ô chứa `custom_json` trên **cả ba** bảng văn bản | `docs/ext.rs:604`, `:732`; `0014_docs.sql:22,52,86` |

Văn bản phân theo `kind` = `["in", "out", "internal"]` **và** `type_code`, kiểu trường
`CF_TYPES = ["text", "textarea", "number", "date", "select"]`.

Và `docs/ext.rs` còn đọc `doc_relations`, `doc_tags`, `doc_tag_links` — tức **liên kết văn
bản** cũng đã có, thứ mà một commit trước tôi vừa ghi là Base có (`Tạo phiên bản cha và liên
kết văn bản`) mà không biết ta cũng có.

## Đây là lần thứ 11 và 12

Cộng vào bảng đếm: **mười hai lần** suýt ghi thứ đã có thành thứ thiếu, **hai lần** ghi sai
rồi phải sửa. Lần này đặc biệt ở chỗ: tôi suýt **đề nghị HCTH chọn** một việc đã xong.

Quy tắc tôi viết ra một commit trước đã bắt được chính tôi, trong vòng mười phút.

## So với Base thì trường tùy chỉnh của ta ĐẾN ĐÂU

| | Base | CloneBase |
|---|---|---|
| Văn bản | thêm trường theo từng loại văn bản | **có** — `doc_custom_fields`, 5 kiểu |
| Đề xuất | `custom_{input_key}`, tách `-date`/`-time` | **có** — `req_types.fields` |
| Quy trình | trường theo bước, kéo thả | **có** — 20 kiểu |
| Bảng dữ liệu | 6 kiểu cột | **có** — 12 kiểu |
| Nhân sự | thành phần lương + trường tùy chỉnh, **300 hàm công thức** | `hrm_custom_fields` — **không có động cơ công thức** |

**Chỗ còn thiếu thật, thu hẹp lại chỉ còn một**: động cơ công thức kiểu Excel của Base
(`$hệ_số * $lương_cơ_sở`, `IF(AND(...))`). CloneBase có `tables_formula.rs` cho bảng dữ liệu
— **chưa kiểm** nó mạnh đến đâu và có dùng được cho lương không. Không đoán.

## Danh sách việc, sửa lại

~~1. Trường tùy chỉnh theo loại cho văn bản/đề xuất/quy trình~~ → **đã có cả ba**

1. **Tầng bài đăng + bình luận** — vắng ở mọi phân hệ; Base có ở cả Workflow lẫn Request;
   đã kiểm bằng `grep wf_posts|wf_comments` → 0 và không migration nào
2. **Hai hành động nối phân hệ** (tạo phiếu quy trình, tạo đề xuất) — 4/17 → 9/17 cặp
3. **Đề xuất "direct"** — `requests/flow.rs:870` bắt buộc `type_id`, đã kiểm
4. **Bước song song cho Quy trình** — đang dở, còn bước 3–6
5. Các bước đa đơn vị 2–5
6. Động cơ công thức cho lương — chỉ cần khi bán ra ngoài ngành

Bốn mục đầu đều **đã kiểm bằng mã**, không phải suy đoán.
