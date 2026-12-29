# Đổi mốc: CloneBase là CÁI BÀN, không phải bản sao cấu hình của Ban

> HCTH chốt hướng **29/12/2026**: *"Base là cái bàn để bán cho công ty và các cơ quan, còn
> sản phẩm hiện tại bạn thấy chỉ là sản phẩm cấu hình của từng công ty. Định hướng phần mềm
> clone của chúng ta phải hoàn thiện để có thể đa dạng chức năng, là cái bàn đa năng để có
> thể bán được cho các cơ quan khác."*

## Tôi đã đo sai mốc

Cả ngày 29/12 tôi đối chiếu CloneBase với **22 app Ban mình đang dùng**, rồi kết luận
"chỉ còn thiếu 7 app". Con số đó đúng, nhưng **mốc thì sai**:

| | Mốc cũ (sai) | Mốc đúng |
|---|---|---|
| So với cái gì | 22 app Ban đang dùng | Năng lực của **cái bàn** |
| Đó là gì | Sản phẩm **đầu ra** của một khách | **Công cụ** sinh ra mọi đầu ra |
| Đo được điều gì | CloneBase có chạy được cho Ban không | CloneBase có bán được cho cơ quan khác không |

Tài liệu `BASE-THAT-CUA-BAN.md` vẫn đúng về sự thật (Ban dùng 22 app), nhưng **không được
dùng làm đích đến**. Nó chỉ là khách hàng số 1.

## Đo mức "bán được" — làm ngay 29/12

### Chỗ chặn lớn nhất: KHÔNG CÓ ĐA ĐƠN VỊ

```
grep -rn "tenant|org_id|don_vi_id" --include=*.rs  →  0 kết quả
```

Toàn hệ thống dựng cho **một cơ quan**. Không có khái niệm đơn vị/khách hàng ở tầng dữ liệu.
Muốn bán cho cơ quan thứ hai thì hoặc dựng riêng một bản cho mỗi nơi, hoặc sửa tận gốc.
Đây là việc kiến trúc, **không phải việc thêm tính năng** — và là rào chắn thật sự.

Ba cách, phải chọn trước khi làm tiếp:

| Cách | Nghĩa là | Được | Mất |
|---|---|---|---|
| **A. Mỗi cơ quan một bản** | Mỗi nơi một CSDL + một tiến trình riêng | Không sửa mã; cô lập dữ liệu tuyệt đối — hợp với dữ liệu dân | Mỗi nơi một lần cài, vá lỗi phải vá từng nơi |
| **B. Một bản, nhiều đơn vị** | Thêm `org_id` vào mọi bảng + mọi truy vấn | Một nơi vá, mọi khách được vá | Sửa tận gốc; **mỗi chỗ quên `org_id` là một vụ lộ dữ liệu giữa hai cơ quan** |
| **C. Lai** | Một mã nguồn, mỗi cơ quan một CSDL | Không rò chéo; vẫn một mã nguồn | Phải làm bộ định tuyến theo tên miền |

Với phần mềm giữ **PII người dân** và hồ sơ GPMB, cách **B rủi ro nhất**: một câu SQL quên
`org_id` là cơ quan này đọc được hồ sơ dân của cơ quan kia. **C** giữ được cả hai mặt.
Việc này HCTH quyết, không phải tôi.

### Tên cơ quan: đỡ hơn tôi lo

66 chỗ nhắc tên Ban trong mã Rust. Nhưng **phần lớn là giá trị mặc định nằm sau thiết lập**,
không phải đóng cứng:

```rust
setting_str(db, "org.name", "Ban Quản lý dự án đầu tư xây dựng phường Bình Quới")
svc.setting("org.parent")  // mặc định "Ủy ban nhân dân phường Bình Quới"
```

Cơ quan khác chỉ cần đổi thiết lập `org.name` / `org.parent` / `org.short_name`. Đúng cách làm.

> **ĐÍNH CHÍNH 29/12/2026 (đợt đo cuối)** — đoạn ngay dưới **GHI SAI**, giữ lại để thấy chỗ sai.
> `citizen/consts.rs` **KHÔNG đóng cứng**: nó là `default_config()`, được gộp với
> `settings['citizen.config']` ở `citizen/mod.rs:736` — *"Cấu hình đã gộp mặc định + settings"*.
> Chuỗi "Bình Quới" ở `consts.rs:156` là **giá trị mặc định ghi đè được**, y như `kpi.ext_config`.
> Cơ quan khác chỉ cần ghi `citizen.config`, **không phải sửa mã**.
> Lần thứ **sáu** cùng một kiểu lỗi: `grep` ra chuỗi rồi kết luận, không đọc xem ai gọi nó.
> Xem [BANG-DOI-CHIEU-CUOI.md](BANG-DOI-CHIEU-CUOI.md) §3.

~~Còn đóng cứng thật, phải sửa: `citizen/consts.rs` (nơi ký "Bình Quới", ký hiệu văn bản
`BQLDA-HCTH`, nhãn *"Thuộc thẩm quyền giải quyết của Giám đốc Ban QLDA"*), và 8 chỗ gọi
thẳng vai trò `gpmb_officer` / `citizen_officer` / `ipm_manager`.~~ (vai trò gọi thẳng: **7** chỗ, đếm lại 29/12)

### Phân hệ riêng của Ban, cơ quan khác không cần

`gpmb` (5 tệp), `citizen` (11), `ipm` (9) là nghiệp vụ của Ban QLDA. Một sở/phòng khác mua về
sẽ không dùng. Phải **bật/tắt được theo đơn vị**, không ép cài hết.

## Danh sách "bán được" — khác hẳn danh sách cũ

| Việc | Vì sao cần khi bán | Hiện trạng |
|---|---|---|
| **Đa đơn vị** (chọn A/B/C ở trên) | Không có thì không bán được cho nơi thứ hai | **Chưa có gì** |
| **Bật/tắt phân hệ theo đơn vị** | Mỗi cơ quan một nhu cầu | Có `PORTED_MODULES` nhưng là cờ toàn hệ thống, không theo đơn vị |
| ~~Tự dựng vai trò từ đầu~~ | — | **ĐÃ CÓ.** Kiểm 29/12: `POST/PUT/DELETE /api/admin/roles`, mã tự đặt (`^[a-z0-9_]+$`), gán quyền cùng transaction, có cả xem tác động trước khi đổi. Tôi ghi sai ở bản đầu. |
| **Bộ mẫu quy trình theo ngành** | Khách mới cần có cái chạy ngay | Có "Nạp bộ mẫu chuẩn" — nhưng là mẫu của Ban |
| **Thương hiệu theo đơn vị** (tên, dấu, mẫu in) | Văn bản phải mang tên cơ quan họ | Một phần: qua thiết lập `org.*` |
| Gỡ chữ "Bình Quới"/"BQLDA" khỏi `citizen/consts.rs` | Lộ khách hàng gốc | Chưa |

## Điều KHÔNG đổi

Hướng "dựng động cơ, không chép cấu hình" mà HCTH chỉ ra hôm nay càng đúng hơn khi bán ra
ngoài. Và phần động cơ đã khá: trình dựng quy trình có luật điều kiện nhiều nhóm, ba loại luật
trên mỗi bước, 12 loại trường gồm bảng và công thức. **Cái bàn đã có mặt bàn.** Thiếu là
**chân bàn để kê được ở nhiều cơ quan**.

## Đính chính 29/12 — lần thứ tư

Dòng "vai trò đóng cứng 11 mã" ở bảng trên là **tôi ghi sai**, đã sửa. Kiểm lại mã thì vai trò
tạo/sửa/xoá được từ giao diện quản trị, mã tự đặt, gán quyền ngay.

Đây là **lần thứ tư trong một ngày** tôi nói thiếu một thứ hoá ra đã có: rẽ nhánh, khối song
song, lưu trữ nhiệm vụ, rồi vai trò. Ghi lại thành quy tắc vì nó tốn thật:

> **Đọc mã trước khi ghi vào danh sách thiếu.** Một dòng sai trong tài liệu nguồn làm phiên sau
> dựng lại thứ đang chạy.
