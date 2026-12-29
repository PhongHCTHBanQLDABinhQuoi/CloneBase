# Soát "chỉ một cơ quan" — đo được cái giá của từng cách đa đơn vị

> Đo **29/12/2026** trên `platform-rust/crates`. Mục đích: biến khuyến nghị kiến trúc từ ý kiến
> thành con số, để HCTH chốt A/B/C trên bằng chứng chứ không trên lời tôi nói.

## Hệ thống đang giả định "chỉ có một cơ quan" ở đâu

| Chỗ | Số lượng | Vì sao chặn đa đơn vị |
|---|---:|---|
| Câu SQL chạm bảng nghiệp vụ | **4.848** | Mỗi câu phải kẹp thêm `org_id` nếu dùng chung CSDL |
| Chỗ đọc/ghi `settings` | **246** | Bảng `settings` khoá `key TEXT PRIMARY KEY` — **một cấu hình cho cả hệ thống** |
| Khoá duy nhất toàn hệ thống | **38** | Phải thành duy nhất *theo từng cơ quan* |
| Giám đốc | 1 | `org.director_user_id` — một người duy nhất cho cả hệ thống |

### Khoá duy nhất — chỗ vỡ ngay lập tức

```sql
CREATE UNIQUE INDEX idx_doc_out_number ON doc_outgoing(year, series, number)
CREATE UNIQUE INDEX idx_doc_int_number ON doc_internal(book_id, year, number)
CREATE UNIQUE INDEX idx_req_code       ON req_requests(code)
CREATE UNIQUE INDEX ux_ast_assets_code ON ast_assets(code)
```

Hai cơ quan dùng chung một CSDL thì **cả hai đều có công văn số 01/2027**. Câu lệnh thứ hai
báo lỗi trùng khoá. Không phải lỗi hiếm — là chuyện xảy ra ngày đầu tiên.

## Giá của từng cách, bằng số

| | A. Mỗi cơ quan một bản | B. Dùng chung CSDL, thêm `org_id` | C. Một mã nguồn, mỗi cơ quan một CSDL |
|---|---|---|---|
| Câu SQL phải sửa | 0 | **4.848** | 0 |
| Chỗ `settings` phải sửa | 0 | **246** | 0 |
| Khoá duy nhất phải sửa | 0 | **38** | 0 |
| Rò dữ liệu giữa hai cơ quan | Không thể | **Mỗi câu quên `org_id` là một vụ** | Không thể |
| Vá một lỗi cho mọi khách | Phải vá từng nơi | Một lần | Một lần |
| Việc phải làm thêm | Quy trình cài đặt | Sửa tận gốc + soát 4.848 câu | **Bộ định tuyến theo tên miền** |

## Khuyến nghị: cách C

Không phải vì C đẹp, mà vì **B không kiểm soát được rủi ro** trên phần mềm này.

Cách B đòi soát đúng **4.848 câu SQL**, và chỉ cần sót **một** câu là cơ quan này đọc được hồ
sơ hộ dân của cơ quan kia. Không có cách kiểm thử nào bảo đảm hết 4.848 câu, và sai sót kiểu
này không lộ ra lúc chạy thử — nó lộ ra khi đã có hai khách hàng thật và dữ liệu thật.
Với dữ liệu GPMB và PII người dân, đó là rủi ro không được phép nhận.

Cách C được đúng cái A được (dữ liệu cô lập tuyệt đối, **0 câu SQL phải sửa**) và đúng cái B
được (một mã nguồn, vá một lần cho mọi khách). Giá phải trả là bộ định tuyến theo tên miền —
một việc, làm một lần, không rải khắp 4.848 chỗ.

## Nếu chọn C thì làm gì

1. Bộ định tuyến: tên miền → đường dẫn CSDL của cơ quan đó.
2. Lệnh tạo cơ quan mới: dựng CSDL trống, chạy migration, gieo vai trò + quyền, đặt `org.*`.
3. Danh sách phân hệ bật cho từng cơ quan (`gpmb` · `citizen` · `ipm` chỉ Ban QLDA cần).
4. Quy trình vá: một bản mã, chạy migration lần lượt trên từng CSDL.

Bước 1 và 2 là việc nền, không đụng nghiệp vụ — làm trước được ngay sau khi HCTH chốt.

## Đã dọn xong trước khi chốt

Ba đợt ngày 29/12 gỡ hết danh tính Ban QLDA Bình Quới khỏi mã (`3db880f`, `785843f`, `5a819ac`):
nơi ký và ký hiệu cơ quan ra thiết lập `org.*`; 26 chỗ nhắc tên phòng của Ban thành tên bộ phận
chung. Phần này đúng dù sau cùng chọn A, B hay C.

Căn cứ pháp lý thì giữ — Luật Đất đai 2024, Luật Đầu tư công 58/2024/QH15, Luật Đấu thầu
22/2023/QH15, Nghị định 175/2024/NĐ-CP là luật chung cả nước, cơ quan nào cũng dùng.

