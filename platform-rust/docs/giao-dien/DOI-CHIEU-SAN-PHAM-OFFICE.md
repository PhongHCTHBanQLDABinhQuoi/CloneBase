# Sửa lại: Base Office đo theo SẢN PHẨM, không theo API

Đo 29/12/2026 từ **32 bài hướng dẫn sử dụng chính thức** của Base Office (help.base.vn,
có sẵn trong máy). Tài liệu này **sửa** `DOI-CHIEU-API-OFFICE.md`.

## Chuyện đã xảy ra

Một giờ trước tôi viết `DOI-CHIEU-API-OFFICE.md`, kết luận *"ở phân hệ văn bản, CloneBase đi
trước Base khá xa"* — dựa trên **2 endpoint** mà API Office của Base hở ra.

Ngay commit sau đó, khi đo Table, tôi tự viết cảnh báo: *"tôi đo API công khai, KHÔNG đo sản
phẩm… API chỉ hở ra 3 endpoint không có nghĩa sản phẩm chỉ có bấy nhiêu"*.

Rồi tôi đọc tài liệu hướng dẫn. **Cảnh báo đó đúng, và nó trúng ngay bài của chính tôi.**

## Những thứ tôi viết là Base KHÔNG CÓ, mà Base CÓ

| Tôi viết | Thực tế |
|---|---|
| "Base Office API không có gì tương đương [trình ký]" | *Thiết lập cách duyệt văn bản **lần lượt*** — tích ở Loại văn bản: "Những người xem duyệt sẽ duyệt văn bản một cách lần lượt" |
| *(không nhắc)* | *Thiết lập **SLA** cho người duyệt văn bản* |
| "Base chỉ có `scode-prefix` — một tiền tố, **không có sổ**" | *Tạo **sổ văn bản*** — có, nhưng nghĩa khác (xem dưới) |
| *(không nhắc)* | *Cách **xóa tạm** văn bản* + *Cách **xóa vĩnh viễn** văn bản* |
| *(không nhắc)* | *Tạo **cây thư mục** và phân quyền tạo văn bản từng thư mục* |
| ta có `reply_to_incoming_id`, ngụ ý Base không liên kết được | *Tạo **phiên bản cha** và **liên kết văn bản*** |
| *(không nhắc)* | *Gửi văn bản từ Office đến **email ngoài hệ thống*** |
| *(không nhắc)* | *Cách **in văn bản theo mẫu*** · *Upload văn bản **hàng loạt*** · *Tạo **công việc** trong văn bản* |
| *(không nhắc)* | *Chỉnh sửa văn bản **sau khi ban hành**, theo từng cấp phân quyền* |

## Hai chỗ khái niệm KHÔNG TRÙNG — nói cho đúng

### "Sổ văn bản" hai bên là hai thứ khác nhau

**Base**: *"Kho lưu trữ giúp ghi nhận thông tin lưu trữ **bản cứng** của công văn bao gồm
Văn phòng (địa điểm lưu trữ), Kho lưu trữ (vị trí lưu trữ) và sổ văn bản (**Sổ lưu trữ văn
bản cứng**)"*. Tức theo dõi **tờ giấy nằm ở đâu**: văn phòng nào → kho nào → sổ nào.

**CloneBase** `doc_internal_books`: `code`, `abbr`, `suffix`, `dept_in_symbol` — là **sổ cấp
số**, dùng để dựng ký hiệu và đếm số.

**Base có thứ ta KHÔNG CÓ**: theo dõi vị trí lưu trữ bản cứng. Với cơ quan nhà nước còn lưu
hồ sơ giấy thì đây là việc thật.

### Mã văn bản: Base là KHUÔN MẪU, ta là CẤU TRÚC

Base cho người dùng tự viết khuôn: `{text}`, `{counter}`, `{day}`, `{month}`, `{year}` —
ví dụ `QD/{counter}/{day}/{month}/{year}`. Cộng FAQ *"Reset mã văn bản về 1 khi sang năm
mới"*.

CloneBase dựng ký hiệu từ `abbr` + `suffix` + `dept_in_symbol` — **cố định hình dạng**, có
bộ đếm theo sổ và khoá duy nhất `(book_id, year, number)`.

Base **mềm hơn** (người dùng tự đặt khuôn). Ta **chặt hơn** (có mã phòng, chống trùng số ở
mức CSDL). Không bên nào hơn — hai lựa chọn đánh đổi khác nhau.

## ĐIỀU QUAN TRỌNG NHẤT rút ra — và nó đúng ý HCTH nói hôm đầu

Base Office có *"Thêm **trường dữ liệu tùy chỉnh** trong từng loại văn bản"* và *"Thiết lập
**Loại văn bản**"*. Tức **độ khẩn, độ mật, số trang, kênh nhận — quản trị của Base TỰ THÊM
được** vào từng loại văn bản.

CloneBase có sẵn `urgency`, `secrecy`, `pages`, `channel` **là cột trong CSDL**.

Đây không phải chuyện ai có nhiều trường hơn. Đây là:

> **Base là cái khuôn để cơ quan tự dựng. CloneBase là sản phẩm đã dựng sẵn cho một ngành.**

HCTH nói đúng điều này hôm đầu, về Workflow: *"base của nó chỉ là nơi cho các phần để tôi
kéo thả, làm ra các quy trình đó chứ ban đầu thì các quy trình đó không có"*. **Office cũng
vậy. Và có lẽ cả 29 phân hệ đều vậy.**

Hệ quả cho hướng đa đơn vị:
- Cột cứng thì **chuẩn hoá được, báo cáo được, kiểm quyền được** — tốt cho một ngành.
- Nhưng bán cho cơ quan khác mà họ cần trường ta không có, thì họ **chờ ta sửa mã**; ở Base
  họ tự thêm.
- Nên "cái bàn đa năng" **không phải là thêm cho đủ trường**, mà là **có đường cho cơ quan
  tự thêm** — đúng cái Base gọi là trường tùy chỉnh theo loại văn bản.

CloneBase đã có `hrm_custom_fields`/`hrm_custom_values` và `tbl_columns`. **Chưa kiểm** văn
bản có đường tương tự chưa. Không đoán.

## Vẫn đúng sau khi sửa

Những thứ tôi vẫn tin Base không có, vì Base bán cho doanh nghiệp chứ không cho cơ quan nhà
nước — nhưng nay ghi là **chưa thấy bài nào**, không phải "chắc chắn không có":

- Ngạch / bậc / hệ số / nâng lương định kỳ (HRM — Base dùng lương vùng)
- Theo dõi **đã đọc + xác nhận + số lần nhắc** trên văn bản nội bộ (`doc_internal_reads`)
- Biên chế theo vị trí việc làm (`hrm_job_position_quotas`)

## Cách làm từ nay

**Đo API trước để biết hợp đồng dữ liệu. Đọc tài liệu hướng dẫn trước khi kết luận về sản
phẩm.** Không bao giờ viết "Base không có X" chỉ vì API không hở ra X.

Số bài hướng dẫn đã đếm: HRM **131** · Workflow **81** · Request **62** · Office **32** ·
Table **7**.

Riêng Table: 7 bài, và bài tổng quan nói rõ *"Gồm **3 phần**: Table, Column, Record"*, 6 kiểu
cột (text, number, select, select-m, date, checkbox), 4 mức quyền. **Không bài nào** về
khung nhìn, biểu mẫu hay thùng rác → với Table thì kết luận "Base mỏng thật" **đứng vững**,
vì đã kiểm cả hai nguồn.

## Việc tiếp

- [ ] Đọc 131 bài HRM — phân hệ API hở ít nhất so với độ lớn sản phẩm
- [ ] Kiểm văn bản của CloneBase có trường tùy chỉnh theo loại chưa
- [ ] Theo dõi vị trí lưu trữ bản cứng (văn phòng → kho → sổ)
