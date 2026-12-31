# ĐÃ CHẠY — 31/12/2026, HCTH cho phép

**Tất cả ĐẠT, 0 lỗi.** Không phép nào hỏng. Nhưng số thật **lớn hơn** ước lượng bằng đọc mã:

| Bộ | Cổng (bỏ qua tệp `local`) | Cục bộ (chạy hết) | Thêm |
|---|---:|---:|---:|
| `core` | 404 | **420** | +16 |
| `hrm` | 275 | **294** | +19 |
| `meetings-booking` | 134 | **143** | +9 |
| `payroll` | 150 | **304** | +154 |
| `requests-workflow` | 174 | **191** | +17 |
| `tasks` | 225 | **241** | +16 |
| **Tổng** | 1362 | **1593** | **+231** |

Tôi ước bằng đọc mã là **~167**; chạy thật ra **231**. Riêng `payroll` ước 69 mà thật là **+154**.
Đếm `ok(`/`eq(` trong mã **đếm hụt**, vì một dòng gọi có thể sinh nhiều khẳng định trong vòng lặp.

> Nên câu đúng bây giờ là: **34 bộ / 4819 phép ở chế độ cổng, cộng 231 phép nữa chạy riêng, tất cả đạt.**

**Cách chạy lại** (dữ liệu tạm, KHÔNG đụng `data/app.db` thật):

```
DATA_DIR=<thư-mục-tạm> DB_PATH=<thư-mục-tạm>/app.db SEED_DEMO=true \
  ADMIN_PASSWORD=<mk-tạm> DEFAULT_PASSWORD=<mk-tạm> node tests/contract/run.mjs <bộ>
```

Bỏ `--base` thì runner tự dựng máy chủ, nên bước `local` mới chạy.

> **Còn lại:** cho các bước này vào một lượt riêng của cổng kiểm, để chúng không nằm ngoài phép đo
> định kỳ. Hiện phải chạy tay bằng lệnh trên.

---

# 167 khẳng định chưa bao giờ chạy trong cổng kiểm

> Đo ngày **31/12/2026** trên `1c36340`. Cách đo: đọc `tests/contract/run.mjs` và mọi `suite.json`.
> **Chưa chạy thử** các tệp này — bảng dưới là *đếm bằng đọc mã*, không phải kết quả chạy.

## Chuyện gì xảy ra

`tests/contract/run.mjs:190`:

```js
if (step.local && opt.base) { res.skipped.push(`${step.file} (chỉ chạy khi runner tự khởi động máy chủ)`); ... }
```

Cổng kiểm (`gate-mod.ps1`) **luôn** truyền `--base`. Nên mọi bước đánh dấu `"local": true` đều bị bỏ
qua, **trong mọi lượt quét từ trước tới nay**.

| Tệp | Khẳng định (đếm bằng đọc mã) |
|---|---:|
| `requests-workflow/inproc-test.js` | 34 |
| `hrm/inproc.mjs` | 20 |
| `core/inproc-test.js` | 19 |
| `tasks/inproc-test.js` | 16 |
| `payroll/unit.js` | 57 (`eq` 43 + `throws` 14) |
| `payroll/sources-unit.js` | 12 |
| `meetings-booking/handover.cjs` | 9 |
| **Tổng** | **~167** |

Khoảng **3,5%** của 4819 phép.

## Vì sao đáng ghi riêng một tệp

Câu đúng phải là **"34 bộ đạt, 4819 phép, và 167 phép chưa bao giờ được chạy"** — không phải "0 lỗi"
trơn. Chưa ai biết 167 phép đó đạt hay hỏng.

Trong đó có **`payroll`** (69 phép, nhiều nhất) — phân hệ tiền lương, nơi một lỗi lặng lẽ là tốn tiền
thật của người lao động chứ không phải lệch một con số trên màn hình.

> Cổng kiểm **không hề giấu**: dòng `bỏ qua: inproc-test.js (chỉ chạy khi runner tự khởi động máy chủ)`
> in ra mỗi lượt. Nó nằm ngay trong đầu ra tôi đọc hàng chục lần đêm nay. Không ai đọc, vì nó nằm ở
> cột ghi chú bên phải cạnh chữ **ĐẠT** màu xanh.
>
> Đó là dạng mù nguy hiểm hơn một lỗi bị giấu: **thông tin có sẵn, hiển thị đều đặn, và bị bỏ qua đều
> đặn vì nó đứng cạnh một chữ trấn an.**

## Việc cần làm (chưa làm)

1. **Chạy 7 tệp này** rồi ghi kết quả thật vào đây. Chúng là phép thử nội tiến trình nên chạy thẳng
   được bằng `node <tệp>` trong thư mục bộ của nó.
2. Nếu đạt hết: cho cổng kiểm **chạy chúng ở một lượt riêng** (runner tự khởi động máy chủ, không
   `--base`), để chúng không nằm ngoài mọi phép đo.
3. Nếu có cái hỏng: sửa, và ghi rõ nó đã hỏng **từ bao giờ mà không ai biết**.
4. Mọi con số "tổng số phép kiểm" từ nay ghi kèm **số phép bị bỏ qua**, không ghi mỗi phần đạt.
