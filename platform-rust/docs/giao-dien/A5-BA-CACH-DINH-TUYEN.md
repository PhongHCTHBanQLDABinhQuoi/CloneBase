# A5 — Tên miền nào → CSDL nào: ba cách, số đo, và cách được chọn

Đo ngày 30/12/2026 trên máy HCTH (RAM 15,9 GB), bản dựng `dev` (chưa tối ưu), CSDL tạm trống,
bật đủ 29 phân hệ và 6 nhóm lõi, `NODE_UPSTREAM` rỗng.

## 1. Ba cách

| | A — mỗi cơ quan một tiến trình | B — một pool chọn theo yêu cầu | C — mỗi cơ quan một Router, chung tiến trình |
|---|---|---|---|
| Sửa handler | 0 | hàng trăm chỗ dùng `st.pg` | 0 |
| Việc phải làm | bộ chuyển tiếp theo `Host` + chạy tiến trình | sửa mọi chỗ chạm CSDL | tách `main.rs` thành `build_app`, phân nhánh theo `Host` |
| Quên một chỗ | không có chỗ nào để quên | rò dữ liệu cơ quan khác | **rò được qua mọi thứ toàn tiến trình** (mục 3) |

Cách B loại ngay: trái lệnh thường trực #2 chỉ cần sót một câu.

## 2. Số đo

| Đo | Working set | Private |
|---|---|---|
| Một tiến trình cổng Rust, vừa khởi động (3 lượt) | 45–46 MB | 21–22 MB |
| Một tiến trình cổng Rust, sau đăng nhập + 180 yêu cầu đọc (3 lượt) | 59–61 MB | 29–30 MB |
| **C**: một tiến trình, hai router, hai CSDL, vừa khởi động | 61 MB | 37 MB |
| Một tiến trình Node (`server/index.js`), vừa khởi động | 127 MB | 130 MB |

Khởi động một tiến trình cổng trên CSDL trống: 5 giây.

- **A**: mỗi cơ quan thêm khoảng 30 MB private. 10 cơ quan ≈ 0,3 GB, 50 cơ quan ≈ 1,5 GB.
- **C**: mỗi cơ quan thêm khoảng 15 MB lúc vừa khởi động (37 so với 22 MB). Rẻ hơn A, nhưng chênh
  lệch chỉ cỡ 150 MB cho 10 cơ quan.
- Ngưỡng ">1 GB một cơ quan thì không bán được" còn cách rất xa.

Số đo là tải nhẹ, CSDL trống. Cơ quan có nhiều dữ liệu và nhiều người dùng sẽ tốn hơn, ở cả A lẫn C;
chưa đo.

## 3. Cách C dựng được, nhưng không tự cách ly

Đã thử: bọc phần dựng router của `main.rs` thành `async fn build_app(cfg, pg) -> Router`, gọi hai
lần với hai CSDL, phục vụ ở hai cổng. Biên dịch và chạy được. (Bản thử không đưa vào kho.)

CSDL thì tách, nhưng phần còn lại của tiến trình thì chung:

| Dùng chung trong một tiến trình | Hệ quả khi có hai cơ quan |
|---|---|
| `BACKUP_DIR`, `UPLOAD_DIR` (biến môi trường, đọc rải rác hơn 20 chỗ) | Bản sao lưu cơ quan B tạo nằm chung thư mục; màn hình sao lưu liệt kê và cho tải theo thư mục đó, nên admin A thấy của B. Đã thấy bản của B rơi vào thư mục chung khi chạy thử; phần liệt kê là đọc mã (`admin/platform.rs`) |
| `NODE_UPSTREAM` | Node giữ dữ liệu của **một** CSDL. Tuyến chưa port của cơ quan B rơi sang dữ liệu cơ quan A |
| `AssetService`, `ChatService`, `esign` tự đọc `NODE_UPSTREAM` từ môi trường | Sự kiện của B gửi sang Node của A dù đã tắt ở cấu hình router |
| `phan_cong.rs` nhớ một tệp phân công cho cả tiến trình | Cơ quan B dùng bảng phân công của cơ quan A |
| Bộ đếm giới hạn tần suất trong bộ nhớ, khoá theo mã người dùng / IP | Mã `1` ở A và ở B là một: cơ quan này làm cơ quan kia bị chặn |
| `data/MAT-KHAU-ADMIN-LAN-DAU.txt` (đường dẫn tương đối) | Hai cơ quan ghi đè lên nhau (đã thấy khi chạy thử) |

Vá từng chỗ thì được, nhưng mỗi `static` hay biến môi trường viết thêm sau này là một chỗ rò mới mà
trình biên dịch không báo. Đó đúng là kiểu "phải đúng ở mọi chỗ" đã làm cách B bị loại, chỉ ít chỗ hơn.

## 4. Đề xuất: **cách A**

Chọn A vì:

1. **Cách ly do hệ điều hành giữ**, không do kỷ luật viết mã. Mọi thứ ở bảng mục 3 tự tách vì mỗi cơ
   quan có môi trường, bộ nhớ và thư mục làm việc riêng.
2. **Không sửa handler nào**, `main.rs` chỉ thêm vài dòng.
3. **Giá chấp nhận được**: khoảng 30 MB một cơ quan.
4. Một cơ quan sập không kéo theo cơ quan khác.

Cái giá: nhiều tiến trình hơn, và các tác vụ định kỳ chạy riêng ở từng tiến trình. Chỉ nên xét lại
cách C khi số cơ quan lên tới hàng trăm và bộ nhớ thành vấn đề thật.

## 5. Đã dựng gì

`platform-web/src/bin/dinh-tuyen.rs`:

- **Danh bạ** là một CSDL SQLite riêng (`CONTROL_DB`), bảng `co_quan` và `ten_mien`. A4 chưa dựng
  danh bạ, nên đây là bản tối thiểu; không bảng nghiệp vụ nào thêm cột cơ quan.
- Đọc danh bạ ở **mỗi yêu cầu**: thêm hay ngừng cơ quan có hiệu lực ngay, không khởi động lại.
- Tên miền lạ, cơ quan đã ngừng ⇒ `421`. Không có cơ quan mặc định.
- Tiến trình cơ quan chạy với môi trường **xoá sạch rồi đặt lại**; chỉ nghe `127.0.0.1`.
- Từ chối phục vụ khi hai cơ quan chung hoặc lồng thư mục, hoặc chung một Node.
- Không tự tạo CSDL: thư mục chưa có `app.db` thì từ chối.

Bộ kiểm: `tests/contract/dinh-tuyen/`.

### Chạy

```powershell
$env:CONTROL_DB = 'D:\...\danh-ba.db'
.\target\debug\dinh-tuyen.exe them bql "Ban QLDA" 'D:\...\data' ten-mien-cua-ban http://127.0.0.1:8081
$env:DINH_TUYEN_BIND = '127.0.0.1:8090'
.\target\debug\dinh-tuyen.exe
```

`them` cần thư mục đã có `app.db`. Tạo CSDL cho cơ quan mới là việc của A6.

**Chuyển một hệ đang chạy sang `dinh-tuyen`**, vì tiến trình cơ quan không thừa hưởng môi trường cũ:

- `DEFAULT_PASSWORD` và `INTERNAL_EVENT_SECRET` phải chép vào `<thư-mục>/co-quan.env`. Thiếu khoá sự
  kiện thì thông báo và tự động hoá bên Node không còn nhận sự kiện từ Rust.
- `PORTED_MODULES`, `PORTED_CORE` đặt cho `dinh-tuyen` (hoặc trong `.env` cạnh nó). Để trống thì
  không phân hệ Rust nào được bật.
- `BACKUP_DIR`, `UPLOAD_DIR` cũ bị bỏ qua: sao lưu và tệp nằm ở `<thư-mục>/backups`, `<thư-mục>/uploads`.
  Nếu đang để chỗ khác thì chuyển về trước.

## 6. Giới hạn phải biết trước khi bán cho cơ quan thứ hai

- **Cơ quan không khai Node chỉ dùng được phần đã viết bằng Rust.** Giao diện cũ trong `public/` và
  các tuyến chưa port do Node phục vụ. Muốn có đủ thì mỗi cơ quan thêm một tiến trình Node
  (~130 MB private), hoặc port nốt.
- `dinh-tuyen` không tự chạy Node và không làm TLS. TLS đặt ở lớp trước nó, khi đó đặt
  `TRUST_PROXY=true`.
- Chưa có giao diện quản trị danh bạ.
- Chưa đo dưới tải thật.
