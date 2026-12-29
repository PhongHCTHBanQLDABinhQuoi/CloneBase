# Hai động cơ công thức: có nên gộp không?

> Câu hỏi còn treo từ [KET-LUAN-BASE-LA-CAI-KHUON.md](KET-LUAN-BASE-LA-CAI-KHUON.md) và
> [DOI-CHIEU-PAYROLL.md](DOI-CHIEU-PAYROLL.md). **Trả lời: KHÔNG gộp hai động cơ. CÓ gộp bộ hàm.
> Và có một cái bẫy làm tròn phải tránh.**

CloneBase có **hai** động cơ công thức, cả hai đều đang chạy thật:

| | [`tables_formula.rs`](../../crates/platform-web/src/tables_formula.rs) | [`payroll/formula.rs`](../../crates/platform-web/src/payroll/formula.rs) |
|---|---|---|
| Dòng | 497 | 810 |
| Dùng ở | `tables_http.rs` (`FM`), `tables_svc.rs` (`F`) | phân hệ `payroll` |
| Tham chiếu cột | **ID số (`i64`)** — `parse(src, resolve: Fn(&str) -> Result<i64>)`, `evaluate(ast, get: Fn(i64) -> Option<f64>)` | **mã chuỗi** — `evaluate(ast, get: Fn(&str) -> Result<f64>, tax)` |
| Đổi tên cột | **Không vỡ công thức** — lưu theo ID, có `to_display` / `to_internal` (:418, :444) | Vỡ, vì lưu theo mã |
| Số học | **Khớp JavaScript** — `js_num`, `js_round` (:31, :39) | Riêng — `clean`, `round_to(x, n, mode)` (:359) |
| Tính cả dòng | Không | `compile` → `compute_row` (:572, :722), có `refs` (:334) để xếp thứ tự phụ thuộc |
| Hàm miền nghiệp vụ | Không | `THUE_TNCN` + `progressive_tax` + `brackets_from` + `check_brackets` |

---

## 1. Vì sao KHÔNG gộp

**`tables_formula` cố tình khớp số học JavaScript.** `js_round` ghi rõ trong mã:
*"`Math.round` của JS (làm tròn nửa lên)"*. Đây là ràng buộc của lối strangler-fig: bản Rust phải
ra **đúng từng con số** như bản Node cũ, nếu không bảng dữ liệu đang dùng sẽ lệch. Bỏ ràng buộc đó
để gộp là tự phá cổng đối chiếu Node↔Rust.

**Hai cách tham chiếu cột khác nhau về bản chất**, không phải khác về cách viết. `tables` lưu công
thức theo ID cột nên đổi tên cột an toàn — đó là thiết kế **tốt hơn**, nhưng đổi `payroll` sang ID
nghĩa là chuyển dữ liệu công thức đang có trong `pr_columns.formula`, chạm thẳng vào lương.

**`payroll/formula.rs` đã tách đúng chỗ rồi.** `parse` và `evaluate` **không biết gì về lương**:
`evaluate` nhận closure `get` để tra biến. Chỉ `compile` / `compute_row` mới là phần của lương. Nên
nó vốn đã là một động cơ dùng chung được — cái thiếu là `tables` dùng nó, mà `tables` **không dùng
được** vì ràng buộc số học JS ở trên.

---

## 2. CÁI BẪY: làm tròn số âm cho ra kết quả KHÁC NHAU

Hai hàm làm tròn trông như nhau nhưng **không bằng nhau**:

```rust
// tables_formula.rs:39 — Math.round của JS, làm tròn nửa LÊN (về phía +∞)
pub(crate) fn js_round(x: f64) -> f64 { (x + 0.5).floor() }

// payroll/formula.rs:359 — làm tròn nửa RA XA SỐ KHÔNG
let sign = if x < 0.0 { -1.0 } else { 1.0 };
let ax = clean(x.abs() * f);
let r = match mode { "up" => ax.ceil(), "down" => ax.floor(), _ => (ax + 0.5).floor() };
clean(sign * r / f)
```

Với **x = −2,5**:

| | Phép tính | Kết quả |
|---|---|---|
| `tables::js_round` | `(−2,5 + 0,5).floor()` = `(−2,0).floor()` | **−2** |
| `payroll::round_to` | dấu = −1, `(2,5 + 0,5).floor()` = 3 | **−3** |

Số âm trong bảng lương là chuyện **bình thường**: khấu trừ, truy thu, điều chỉnh kỳ trước.
Gộp hai hàm làm tròn mà không nghĩ sẽ **đổi số tiền đã trả** hoặc **phá đối chiếu Node↔Rust** ở
`tables` — và cả hai đều **im lặng**, không báo lỗi nào.

Ghi lại đây để phiên sau đừng "dọn trùng lặp" rồi làm sai lương.

---

## 2b. ⛔ SỬA MỤC 3 BÊN DƯỚI: "bù chéo bộ hàm" KHÔNG RẺ như tôi viết

Tôi đã gọi việc bù chéo bộ hàm là **"phần rẻ nhất và an toàn nhất"**. Kiểm lại bằng mã Node
thì **không phải**.

Cả hai động cơ Rust đều là **bản port trung thành, khớp CHÍNH XÁC với Node**:

| | Hàm chính | Node | Rust |
|---|---|---|---|
| `tables` | `ABS AND AVG CEIL FLOOR IF MAX MIN NOT OR ROUND SUM` (12) | `server/modules/tables/formula.js` | `tables_formula.rs` — **giống hệt** |
| `payroll` | 15 hàm + 5 bí danh tiếng Việt | `server/modules/payroll/formula.js:45` (`NEU: 'IF', VA: 'AND', HOAC: 'OR', KHONG: 'NOT', TONG: 'SUM'`) | `payroll/formula.rs:99-103` — **giống hệt** |

**Sự khác nhau giữa hai bộ hàm là THỪA KẾ TỪ NODE**, không phải cẩu thả của bản Rust. Node vốn có
hai động cơ khác nhau; bản Rust chép đúng từng cái. **Thêm một hàm vào Rust mà Node không có là tự
phá cổng đối chiếu**: công thức viết `VA(...)` sẽ chạy ở Rust và **hỏng ở Node**. Cổng sẽ bắt —
`tests/contract/payroll/api.js` có 132 phép thử, trong đó có kiểm công thức, và có bộ `tables`.

**Nên bộ hàm dưới đây đọc như MỘT ĐỀ XUẤT SẢN PHẨM, không phải việc dọn dẹp.** Làm nó nghĩa là
sửa **cả Node lẫn Rust** cùng lúc, hoặc đợi `tables` và `payroll` port xong hẳn rồi Node thôi phục vụ
chúng. Đó là quyết định của HCTH, không phải việc tự làm.

*(Suýt sai lần nữa khi kiểm: tôi so **nhánh bí danh** của Rust với **khoá bảng hàm** của Node, ra
"Rust thừa 5 hàm", suýt viết thành lỗi lệch. Đọc tiếp mới thấy Node có đúng bản đồ ấy ở dòng 45.)*

---

## 3. Bộ hàm — đề xuất sản phẩm (xem mục 2b trước khi làm)

Mỗi bên **đã viết sẵn** những hàm bên kia thiếu. Đây là phần rẻ nhất và an toàn nhất.

**Chung (11):** `ABS` · `AND` · `IF` · `MAX` · `MIN` · `NEU` · `NOT` · `OR` · `ROUND` · `SUM` · `TONG`

**Chỉ `tables` có — `payroll` thiếu (5):** `AVG` · `TRUNGBINH` · `CEIL` · `CEILING` · `FLOOR`

**Chỉ `payroll` có — `tables` thiếu (9):** `VA` · `HOAC` · `KHONG` (tên tiếng Việt của AND/OR/NOT) ·
`LAMTRON` · `LAMTRONLEN` · `LAMTRONXUONG` · `ROUNDUP` · `ROUNDDOWN` · `THUE_TNCN`

Bù chéo xong thì mỗi động cơ có **~25 hàm** thay vì 16 và 19, mà không đụng tới kiến trúc nào.

**Lưu ý khi bù:** `ROUNDUP` / `ROUNDDOWN` sang `tables` phải viết theo **lối JS** (`ceil`/`floor`
trên giá trị **có dấu**), không bê `round_to` sang — xem mục 2. `THUE_TNCN` thì **không nên** đưa
sang `tables`: nó là hàm của miền lương, để ở `payroll`.

---

## 4. Đề nghị

1. **Bù chéo bộ hàm** — việc nhỏ, rõ ràng, có thể làm ngay. Mỗi hàm thêm vào phải có phép thử,
   riêng các hàm làm tròn phải có phép thử **với số âm**.
2. **Giữ hai động cơ riêng** cho tới khi `tables` thôi phải khớp số học Node. Khi `PORTED_MODULES`
   đã nuốt `tables` và cổng đối chiếu không còn chạy cho nó nữa, lúc đó mới tính gộp.
3. **Khi gộp (sau này)**: lấy `payroll/formula.rs` làm lõi (nó đã tách `parse`/`evaluate` khỏi miền
   nghiệp vụ), mang sang cách tham chiếu **theo ID** của `tables` (an toàn khi đổi tên), rồi để mỗi
   phân hệ tự lắp `compile` / `compute_row` của mình.
4. Mô hình **mẫu + cột tự đặt + công thức + hằng số + nguồn** của `payroll` là thứ đáng **nhân rộng
   sang phân hệ khác** — xem [DOI-CHIEU-PAYROLL.md](DOI-CHIEU-PAYROLL.md) mục 4.

---

## 5. Một lần suýt sai nữa

`grep -rn 'tables_formula::'` ra **0 kết quả**. Suýt viết *"`tables_formula.rs` là mã chết, xoá
đi"*. Thực ra nó được gọi qua bí danh: `use crate::tables_formula as F` (`tables_svc.rs`) và
`as FM` (`tables_http.rs`). **Đang chạy thật.**

Lần thứ tư trong ngày, vẫn một kiểu lỗi: `grep` không ra ≠ không có.
