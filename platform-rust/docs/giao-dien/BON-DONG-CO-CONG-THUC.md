# Bốn động cơ công thức: lệch nhau ở đâu, gộp được không?

> Câu hỏi còn treo từ [KET-LUAN-BASE-LA-CAI-KHUON.md](KET-LUAN-BASE-LA-CAI-KHUON.md) và
> [DOI-CHIEU-PAYROLL.md](DOI-CHIEU-PAYROLL.md). Tệp này trước tên `HAI-DONG-CO-CONG-THUC.md`; bản đó
> đếm thiếu `requests` và `workflow`.

**Rust nay có ba bản, khớp ba gốc Node.** `requests` và `workflow` dùng chung [`formula_kit.rs`](../../crates/platform-web/src/formula_kit.rs)
(gộp từ hai bản chép ở `requests/fields.rs` và `workflow/kit.rs`, xem mục 6). Gốc Node của nó là `requests/fieldkit.js` (quy trình bên Node gọi thẳng tệp đó,
[`workflow/service.js:12`](../../../server/modules/workflow/service.js#L12)).

| Bản Rust | Gốc Node | Phân hệ | Tham chiếu |
|---|---|---|---|
| [`formula_kit.rs`](../../crates/platform-web/src/formula_kit.rs) | [`requests/fieldkit.js`](../../../server/modules/requests/fieldkit.js#L121) | Đề xuất, Quy trình | mã trường, `bang.cot` |
| [`tables_formula.rs`](../../crates/platform-web/src/tables_formula.rs) | [`tables/formula.js`](../../../server/modules/tables/formula.js#L18) | Bảng dữ liệu | `{Tên cột}`, lưu theo ID |
| [`payroll/formula.rs`](../../crates/platform-web/src/payroll/formula.rs) | [`payroll/formula.js`](../../../server/modules/payroll/formula.js#L59) | Lương | mã cột, hằng số |

**Trả lời ngắn:** `requests` + `workflow` đã gộp. **Không** gộp `tables` hay `payroll` vào chúng.

---

## 1. Đối chiếu từng hàm

Trong các bảng dưới, `fields`, `kit` là phần `requests` và `workflow`, nay cùng là `formula_kit`.
Số trong ô là số tham số tối thiểu–tối đa; `—` là không có hàm đó. Khai báo:
[`formula_kit.rs:72`](../../crates/platform-web/src/formula_kit.rs#L72),
[`tables_formula.rs:10`](../../crates/platform-web/src/tables_formula.rs#L10),
[`payroll/formula.rs:77`](../../crates/platform-web/src/payroll/formula.rs#L77).

| Hàm | `fields` | `kit` | `tables` | `payroll` |
|---|---|---|---|---|
| `ROUND(x[, n])` | 1–2 | 1–2 | 1–2 | 1–2 |
| `ROUNDUP` / `ROUNDDOWN` | — | — | — | 1–2 |
| `MIN` / `MAX` | 1–30 | 1–30 | 1–50 | 1–30 |
| `SUM` | 1–30 | 1–30 | 1–50 | 1–30 |
| `AVG` | 1–30 | 1–30 | 1–50 | — |
| `ABS` | 1 | 1 | 1 | 1 |
| `CEIL` / `FLOOR` | 1 | 1 | 1 | — |
| `COUNT(bảng)` | 1 | 1 | — | — |
| `IF` | 3 | 3 | 3 | 2–3 (thiếu vế sai thì 0) |
| `AND` / `OR` | — | — | 1–20 | 1–30 |
| `NOT` | — | — | 1 | 1 |
| `THUE_TNCN` | — | — | — | 1 |
| Tên khác | không | không | `AVERAGE`, `TRUNGBINH`, `TONG`, `NEU`, `CEILING` | `LAMTRON`, `LAMTRONLEN`, `LAMTRONXUONG`, `NEU`, `VA`, `HOAC`, `KHONG`, `TONG` |

Thứ tự tham số giống nhau ở mọi hàm chung: `ROUND(giá trị, số chữ số)`, `IF(điều kiện, đúng, sai)`.

## 2. Toán tử và thứ tự ưu tiên

Từ lỏng đến chặt:

| Bản | Thứ tự | `^` | `%` | `a<b<c` | Dấu `;` thay `,` |
|---|---|---|---|---|---|
| `fields`, `kit` | so sánh → `+ -` → `* / %` → dấu âm → `^` | có, kết hợp phải | chia lấy dư | lỗi cú pháp | không |
| `tables` | so sánh → `+ -` → `* / %` → dấu âm | không | chia lấy dư | tính từ trái | có |
| `payroll` | so sánh → `+ -` → `* /` → dấu âm | không | **phần trăm**: `5%` = 0,05 | tính từ trái | có |

`-2^2` ra `-4` ở `fields`/`kit`. `%` là chỗ dễ nhầm nhất: cùng một ký hiệu, hai nghĩa.

Giới hạn độ dài / số ký hiệu / độ sâu: `fields`, `kit` 500/300/60; `tables` 1000/400/40; `payroll` 500/300/40.

## 3. Ca biên

| Ca | `fields`, `kit` | `tables` | `payroll` |
|---|---|---|---|
| Gọi hàm không tham số | lỗi khi phân tích | lỗi | lỗi |
| Chia cho 0 | giá trị "không phải số" (`NaN`), kết quả để trống; nhưng so sánh với nó ra 0, nên `if(1/0 > 1, 1, 2)` = 2 ([`formula_kit.rs:312`](../../crates/platform-web/src/formula_kit.rs#L312)) | cả công thức để trống ([`:345`](../../crates/platform-web/src/tables_formula.rs#L345)) | báo lỗi "Chia cho 0" ([`:479`](../../crates/platform-web/src/payroll/formula.rs#L479)) |
| Ô trống | tính là 0 | tính là 0 trong phép toán; `SUM`/`AVG`/`MIN`/`MAX` **bỏ qua**; mọi cột tham chiếu đều trống thì kết quả trống ([`:407`](../../crates/platform-web/src/tables_formula.rs#L407)) | tính là 0 ([`num_of`, `:766`](../../crates/platform-web/src/payroll/formula.rs#L766)) |
| Kiểu sai (chữ) | 0 | bên gọi trả về số hoặc trống | 0 |

**`AVG` khác nghĩa:** với hai ô `10` và trống, `fields`/`kit` ra 5, `tables` ra 10.

## 4. Làm tròn

| Bản | `ROUND` số `-2,5` | Số chữ số | Làm tròn kết quả cuối |
|---|---|---|---|
| `fields`, `kit` | **-2** (nửa về phía +∞) | 0..10 | 6 chữ số lẻ ([`formula_kit.rs:356`](../../crates/platform-web/src/formula_kit.rs#L356)) |
| `tables` | **-2** ([`js_round`, `:39`](../../crates/platform-web/src/tables_formula.rs#L39)) | 0..10 | 10 chữ số lẻ ([`:414`](../../crates/platform-web/src/tables_formula.rs#L414)) |
| `payroll` | **-3** (nửa ra xa số 0, [`round_to`, `:359`](../../crates/platform-web/src/payroll/formula.rs#L359)) | -12..10 | không; khử sai số ở 15 chữ số có nghĩa |

Cả ba cách đều khớp bản Node tương ứng. Số âm trong bảng lương là chuyện thường (khấu trừ, truy thu),
nên **đừng "dọn trùng lặp" hàm làm tròn**: số tiền sẽ đổi mà không có thông báo lỗi nào.

---

## 5. Đã đo, đã vá và còn lại

**Cách đo:** chạy cùng một loạt biểu thức qua bốn tệp Rust (tách ra thành chương trình thử riêng) và
ba tệp Node, rồi so từng kết quả.

### `avg()` chia cho 0: không xảy ra được

`kit.rs` chia cho `v.len()`, `fields.rs` chia cho `v.len().max(1)`. Nhưng cả hai chặn `avg()` ngay khi
phân tích (tối thiểu 1 tham số), Node cũng vậy, nên `v.len()` luôn ≥ 1. **Không vá**; có phép thử
`empty_call_is_rejected` ở hai tệp để giữ điều đó.

### Đã vá: `fields` và `kit` lệch Node

| Đầu vào | Node | Rust trước khi vá |
|---|---|---|
| `round(-2.5)`, định dạng tiền của `-1234.5` | -2, -1234 | -3, -1235 |
| `min(1/0, 5)`, `max(1/0, 5)` | trống | 5 |
| `1 ^ (1/0)` | trống | 1 |
| `kit`: công thức đọc ô đánh dấu đã chọn | 1 | 0, nên điều kiện giao người rẽ khác Node |
| `kit`: chuỗi số có khoảng trắng `" 12 "` | 12 | 0 |

Phép thử: cuối hai tệp Rust, và `tests/contract/requests`, `tests/contract/requests-workflow`.
`sum`, `min`, `max` rỗng bị chặn giống `avg`; chia cho trường bằng 0 ra trống ở cả hai phía.

> Bản vá chỉ đổi cách tính từ nay. Giá trị công thức mà cổng Rust đã lưu trước đó (nếu có) giữ
> nguyên cho tới khi phiếu được tính lại.

### Đã hết nhờ gộp (mục 6)

Đo lại bằng 6.976 ca sinh tự động, chạy qua `fields`, `kit` và `fieldkit.js`, trước và sau khi gộp:

| So với Node, số ca lệch | `fields` trước | `kit` trước | sau (cả hai) |
|---|---|---|---|
| Giá trị trường công thức | 156 | 403 | 115 |
| Điều kiện công thức | 89 | 94 | 49 |
| Tổng cột bảng | 0 | 2418 | 0 |
| Kiểm lúc thiết kế | 945 | 268 | 86 |

Sau gộp, hai phân hệ cho kết quả giống hệt nhau trên cả 6.976 ca. 115 và 49 ca còn lại đều có ô chứa
`[5]` hoặc `"0x10"`; trên 4.884 ca không có hai thứ đó, giá trị và điều kiện khớp Node hoàn toàn.
86 ca kiểm cú pháp chỉ khác câu chữ.

### Còn lại, chưa vá

| Nơi | Lệch | Mức độ |
|---|---|---|
| `formula_kit` `as_num` | mảng một số (`[5]`) và chuỗi `0x10`: Node đổi ra số, Rust ra 0 | đầu vào bất thường |
| `formula_kit` `parse_formula` | thừa ký hiệu: Rust báo "Công thức thừa ký hiệu", Node nêu ký hiệu thừa | chỉ câu chữ |
| `tables` `js_round` | `ROUND(0.49999999999999994)` ra 1, Node ra 0 | **chỉ ghi lại**, tệp do lane khác giữ |

`payroll`: loạt biểu thức thử không thấy lệch Node. Với `tables` và `payroll`, phép đo chỉ dùng biểu
thức toàn hằng số, **chưa** đối chiếu đường đọc dữ liệu cột.

---

## 6. Gộp `requests` + `workflow` (đã làm)

[`formula_kit.rs`](../../crates/platform-web/src/formula_kit.rs) giữ phần công thức: phân tích, tính, `check_formulas`, `table_totals`.
`requests/fields.rs` và `workflow/kit.rs` gọi vào. HTML, trường bảng và điều kiện theo trường vẫn chép
đôi, để đợt khác.

### Hành vi đổi có chủ ý (đều đưa về đúng Node)

| Phân hệ | Đầu vào | Trước | Sau |
|---|---|---|---|
| Đề xuất | công thức viết `1.`, `a.`, `a.b.c` | nhận | báo lỗi; công thức đã lưu kiểu này nay ra trống |
| Đề xuất | điều kiện công thức có mã không còn trong biểu mẫu | coi là 0 | đọc dữ liệu |
| Đề xuất | báo lỗi số tham số, cột bảng không tồn tại | "sai số tham số"; không nêu tên bảng | "cần N tham số"; nêu tên bảng |
| Quy trình | trường công thức có mã không khai trong biểu mẫu | đọc dữ liệu | coi là 0 |
| Quy trình | ô bảng là chuỗi số hoặc đúng/sai (tổng, điều kiện, bản in) | bỏ qua | cộng vào |
| Quy trình | ký hiệu đặt sai chỗ, ví dụ `()` | "Công thức không hợp lệ" | "Không mong đợi …" |
| Cả hai | tổng cả bảng (`bang`, không nêu cột) | cộng theo thứ tự `HashMap` | cộng theo thứ tự cột |

**Mã không khai: Node có hai cách đọc.** `computeFormulas` coi là 0, `evalCondTree` đọc thẳng dữ liệu.
Đề xuất cũ của mục này coi đó là một lựa chọn chung; thực ra phải giữ cả hai
(`compute_formulas` và `eval_condition_expr`).

Như đợt vá trước, giá trị công thức đã lưu giữ nguyên cho tới khi phiếu được tính lại.

### Không nên gộp: `tables`, `payroll`

Làm tròn, nghĩa của `%`, `AVG` với ô trống và cách xử chia cho 0 đều khác, và mỗi cái khớp Node của
nó. Gộp nghĩa là đổi số đã tính, kể cả tiền lương. Chỉ nên xét lại khi Node thôi phục vụ hai phân hệ
này. Khi đó lấy `payroll/formula.rs` làm lõi (đã tách `parse`/`evaluate` khỏi nghiệp vụ) và mang sang
cách tham chiếu theo ID của `tables`.

### Bù chéo bộ hàm là việc sản phẩm, không phải dọn dẹp

Khác biệt bộ hàm là thừa kế từ Node. Thêm hàm chỉ ở Rust thì công thức chạy ở Rust mà hỏng ở Node,
nên phải sửa cả hai phía cùng lúc. `THUE_TNCN` nên ở lại `payroll`.
