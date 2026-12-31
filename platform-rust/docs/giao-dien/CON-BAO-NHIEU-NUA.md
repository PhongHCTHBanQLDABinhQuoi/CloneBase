# Còn bao nhiêu nữa? — một trang trả lời thẳng cho HCTH

> Cập nhật **31/12/2026** (Đợt dài 9 — Việc 4). **Viết cho người không đọc mã.**  
> **Không có một con số phần trăm duy nhất cho cả sản phẩm**, vì nó gộp những thứ không cùng đơn vị
> (tuyến kỹ thuật, màn hình, nghiệp vụ nhà nước, và tính năng của Base/Lark) — gộp lại luôn ra một
> con số sai.
>
> **Bằng chứng đi kèm:** [Mâu thuẫn giữa các bản đối chiếu](MAU-THUAN-GIUA-CAC-BAN-DOI-CHIEU.md) ·
> [Nhãn ĐO / ƯỚC](NHAN-DO-UOC-SO-LIEU.md) · [Bản đồ 29 phân hệ](BAN-DO-SAN-PHAM.md) ·
> [Giới thiệu sản phẩm](GIOI-THIEU-SAN-PHAM.md).

---

## 1. Hôm nay người dùng ĐÃ làm được việc gì?

Gom theo **việc thật ở cơ quan**, không kể theo tên mô-đun kỹ thuật:

- **Văn thư & ký duyệt nội bộ:** nhận/phát hành công văn, cấp số theo sổ, chuyển bút phê, trình ký
  điện tử nội bộ có mã kiểm tra toàn vẹn và in giấy xác nhận kèm mã QR.
- **Họp hành & đặt dùng chung:** xếp lịch họp, in giấy mời/biên bản/kết luận khổ A4, đặt phòng
  họp/xe/thiết bị không bị trùng lịch kèm theo dõi km/xăng.
- **Giao việc, mục tiêu & đề xuất:** giao việc kèm tiến độ và phụ thuộc giữa các việc, theo dõi mục
  tiêu theo kỳ, gửi/duyệt đề xuất và chạy quy trình nhiều bước, ủy quyền xử lý khi đi vắng.
- **Bảng dữ liệu tự thiết kế & cộng tác:** tạo bảng theo dõi riêng (14 kiểu cột, công thức, biểu mẫu
  cho người ngoài điền), lưu trữ tài liệu có phiên bản, đăng bảng tin và kho tri thức (đã có bước
  duyệt bài trước khi đăng), nhắn tin nội bộ theo chủ đề.
- **Tài sản, đào tạo & đánh giá:** quản lý tài sản công có kiểm kê, in tem QR và chốt hao mòn năm;
  tổ chức khóa học và bài trắc nghiệm; đánh giá KPI định kỳ; theo dõi hội nhập/nghỉ việc; quản lý dự
  án đầu tư xây dựng.
- **Quản trị một cơ quan & an toàn khởi tạo:** thiết lập cơ cấu phòng ban, vai trò theo lưới quyền,
  ngày lễ, sao lưu/phục hồi, lưu cài đặt đơn vị và cấu hình email thẳng trên hệ thống chính *(mới
  chuyển 31/12)*; **không còn chỗ nào ghi mật khẩu quản trị ra tệp văn bản** — người quản trị đầu
  tiên tự đặt mật khẩu bằng liên kết dùng một lần có hạn 24 giờ.
- **Tách biệt nhiều cơ quan (phần máy):** đã có bộ định tuyến theo tên miền (mỗi cơ quan một tiến
  trình và thư mục dữ liệu riêng; gõ tên miền lạ bị từ chối) và lệnh dòng tạo/xóa cơ quan mới.

---

## 2. Còn THIẾU gì — và thiếu đó CẢN việc gì?

| Còn thiếu | Cản việc gì ngoài đời thật? |
|---|---|
| **Chưa có màn hình web cho quản trị tổng** *(tạo cơ quan, xem sức khỏe, bật/tắt ứng dụng, vai trò phân cấp)* | Mở cơ quan thứ 2 vẫn phải nhờ người kỹ thuật gõ lệnh thay vì cán bộ điều hành tự bấm |
| **Một số thao tác vẫn cần tiến trình phụ chạy kèm** *(gửi thử email, tải/xóa logo, phục hồi sao lưu qua giao diện)* | Chưa gọn được thành một tiến trình duy nhất trên máy chủ cho mỗi cơ quan; tốn thêm bộ nhớ |
| **Còn `~76` thông báo gửi người dùng ghi cứng `"Phòng HCTH"`** *(trong 88 dòng mã vừa đo lại ngày 31/12)* | Cơ quan khác mua về vẫn sẽ thấy chữ `"Phòng HCTH"` trong thông báo dù đã đổi tên đơn vị |
| **Chưa có màn hình chỉnh quyền từng dòng / từng cột cho bảng dữ liệu** *(máy chủ đã làm xong)* | Quản trị cơ quan chưa tự giới hạn ai xem dòng/cột nào mà không phải nhờ kỹ thuật |
| **Bảng dữ liệu còn thua Lark Base** *(chưa có liên kết hai chiều, xem Gantt trong bảng, nhóm cột, đánh số tự động, bảng điều hành nhúng)* | Cản các cơ quan muốn tự xây ứng dụng theo dõi phức tạp ngang Lark Base mà không cần lập trình |
| **Chưa tích hợp chữ ký số CA công vụ & con dấu cơ quan** *(hiện là chữ ký điện tử nội bộ)* | Không dùng thay thế trực tiếp cho văn bản bắt buộc giá trị pháp lý chữ ký số chuyên dùng |
| **Chưa có gọi video, máy chủ email riêng, biên bản ghi âm tự động, AI nội bộ, đăng nhập một lần (SSO)** | Không hợp với đơn vị kỳ vọng một bộ SaaS "có sẵn tất cả ngay ngày đầu" như Lark |
| **Còn thiếu một số tiện ích nhỏ hơn Base** *(như theo dõi vị trí bản cứng công văn, đề xuất tự do, kho linh kiện tồn kho, lịch riêng từng người khi tính hạn quy trình)* | Phải ghi sổ giấy hoặc thao tác vòng cho một vài nghiệp vụ chi tiết *(xem [Giới thiệu sản phẩm](GIOI-THIEU-SAN-PHAM.md) §4)* |
| **Độ tin cậy kiểm chứng:** *mốc **34 bộ kiểm / 0 lỗi / 4.709 phép** đo tối 30/12 nay **đã cũ*** sau 3 lần gộp sáng 31/12 | Chưa thể khẳng định con số phép kiểm hiện hành trên `main` cho tới khi chạy đo lại trọn 34 bộ |

---

## 3. Chỗ nào **KHÔNG BIẾT** *(nói thẳng)*

1. **Không biết phần trăm hoàn thành tổng thể so với toàn bộ Base hay Lark.** Không có tài khoản quản
   trị thật để đếm hết mọi màn hình, mọi nút bấm và mọi màn cấu hình hậu đài của hai hãng đó.
2. **Không biết bao nhiêu % người dùng thực tế thấy ổn trên giao diện mới.** Bảng tự đối chiếu nội bộ
   `CON-THIEU.md` ghi `0 việc thiếu / 2.297` **`[ĐO — tự chấm]`**, nhưng con số đó chỉ so bản mới
   với bản cũ và **chưa kiểm lại hết bằng trình duyệt thật cùng cán bộ dùng hằng ngày**.
3. **Chưa biết có thêm lỗi nào ở tổng 34 bộ kiểm sau 3 lần gộp rạng sáng 31/12 hay chưa** (từng làn
   đều đạt phần của mình, nhưng cả 34 bộ chưa được chạy lại cùng lúc).
4. **Chưa rõ 12 chỗ chênh trong kiểm kê đóng cứng tên cơ quan** *(71 chỗ ban đầu; 3 đợt ghi nhận
   `22 + 24 + 13 = 59`)* — cần đối chiếu lại danh sách các chỗ cố ý giữ theo quy định pháp luật.

---

## 4. Ba việc **cần HCTH quyết** trước khi chốt con số

Chi tiết cả hai vế đều nằm ở [MAU-THUAN-GIUA-CAC-BAN-DOI-CHIEU.md](MAU-THUAN-GIUA-CAC-BAN-DOI-CHIEU.md):

1. **Kiến trúc nhiều cơ quan:** tài liệu ngày 29/12 ghi chốt **Cách C** (chung tiến trình), trong khi
   phần máy đã dựng ngày 30/12 chạy **Cách A** (mỗi cơ quan một tiến trình riêng để tự cách ly).
2. **Phạm vi phân hệ tài sản:** coi *linh kiện tồn kho* và *tự tạo thêm loại biến động* là **không
   làm** (như bảng chốt ngày 28/12) hay là **còn thiếu cần làm** (như các bản đối chiếu ngày 30/12)?
3. **Cách chấm lại danh sách 178 khoảng cách Base/Lark:** còn có mục ghi lệch giữa "Xong" và "chưa
   làm", và có tài liệu cũ ghi `assets ≈ 92%` **`[ƯỚC — không rõ công thức]`**.

   > ✅ **Đã đo một phần — 31/12/2026.** Soát trọn **11 mục ưu tiên Cao** mà
   > `BASE-LARK-CON-THIEU.md` ghi *"Cần máy chủ"*: **8 mục bảng ghi sai hẳn** (máy chủ đã có tuyến
   > hoặc lịch chạy thật), **2 gần chắc là sai**, **1 đúng một phần** (`kpi`: có bằng chứng ở mức
   > cả kỳ, thiếu mức từng tiêu chí). **12 mục khác bảng đã tự ghi *"Đã có API (chỉ UI)"*** nên
   > không cần soát. ⇒ **Cột *"Cần máy chủ"* của danh mục chi tiết không đáng tin**, và phần lớn việc còn
   > lại là **giao diện**, không phải máy chủ. Chứng cứ từng mục: `BASE-LARK-CON-THIEU.md`,
   > mục *"Kết quả soát trọn 11 mục"*.
   >
   > ⛔ **Không áp kết quả này cho con số "28".** 11 mục đó lấy từ **danh mục chi tiết 215 dòng**,
   > không phải từ danh sách *"28 mục còn phải làm thật"* — danh sách đó **không chứa**
   > `delegation`, `automation`, `requests`, `kpi`, `training`. Hai bảng khác nhau.
   >
   > ⚠️ **Đừng đổi sang thái cực kia:** *tuyến có* **không bằng** *tính năng đủ*. Mục `kpi` là ví dụ:
   > nếu chỉ đếm tuyến thì nó đã bị tính nhầm là xong. Cũng **chưa đo** 16 mục ưu tiên thấp hơn,
   > nên **chưa có con số % mới** — chỉ biết con số cũ **cao hơn thực tế**, không biết đúng bao nhiêu.

*(Riêng việc **lý do thất bại ở quy trình** — cho nhập tự do hay chặn theo danh sách — cần nhóm kỹ
thuật Backend chốt.)*
