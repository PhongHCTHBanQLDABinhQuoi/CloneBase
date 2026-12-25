# Giao việc: 559 mục còn lại so với giao diện cũ

Bộ này **khác** bộ `giao-viec-base-lark/`. Hai bộ đo hai thứ:

| Bộ | Đo cái gì | Khối lượng |
|---|---|---:|
| `giao-viec-con-thieu/` (bộ này) | Giao diện mới `/ui` so với **web nội bộ cũ** đang bị thay thế | 559 mục |
| `giao-viec-base-lark/` | Hệ thống so với **Base / Lark** | 239 mục |

Không trùng nhau: 239 mục kia là chức năng Base/Lark có mà web cũ của Ban cũng **không** có, nên không nằm trong các bảng đối chiếu.

## Tình hình hiện tại (chấm 25/12/2026, sau khi gộp gói 07 và 08)

2 297 chức năng trên 29 phân hệ: **Có 1 738 · Một phần 452 · Thiếu 107** → mức phủ ≈ **85%**.

## Tám gói

| Gói | Tệp | Phân hệ | Thiếu | Một phần | Cộng |
|---|---|---|---:|---:|---:|
| 1 | `01-nen-tang.md` | portal · dashboard · chat | 12 | 11 | **23** |
| 2 | `02-phe-duyet-quy-trinh.md` | requests · workflow · esign · delegation | 14 | 64 | **78** |
| 3 | `03-nhan-su.md` | hrm · onboarding · recruit · training | 13 | 63 | **76** |
| 4 | `04-cham-cong-luong-kpi.md` | payroll · goals · attendance · timeoff · kpi | 20 | 99 | **119** |
| 5 | `05-van-thu-tai-lieu-bang.md` | tables · drive · docs · news | 30 | 93 | **123** |
| 6 | `06-hop-dat-cho-cong-viec.md` | meetings · booking · tasks | 14 | 79 | **93** |
| 7 | `07-du-an-dat-dai-tai-san.md` | ipm · gpmb · assets · citizen | 1 | 3 | **4** |
| 8 | `08-quan-tri-tu-dong-hoa.md` | admin · automation | 3 | 40 | **43** |

Cách chia **trùng đúng** cách chia của `giao-viec-base-lark/`, cố ý: cùng một người ôm một mảng nghiệp vụ thì làm cả hai danh sách của mảng đó, không có hai phiên cùng sửa một tệp.

## Thứ tự đề nghị

**5 → 4 → 2 → 6**. Gói 5 và gói 4 chiếm 242 trong 559 mục, và là hai mảng người dùng chạm hằng ngày (văn thư, chấm công). Gói 7 chỉ còn 4 mục — ghép vào bất kỳ ai rảnh.

## Lệnh giao

```
cd "D:\code banqlda\CloneBase"; claude --dangerously-skip-permissions "Doc platform-rust\docs\giao-dien\giao-viec-base-lark\00-LUAT-CHUNG.md roi lam theo platform-rust\docs\giao-dien\giao-viec-con-thieu\05-van-thu-tai-lieu-bang.md"
```

Đổi tên tệp cuối cho gói khác.

## Hai gói đang vướng phiên khác

Gói 1 và gói 8 của bộ này **đụng tệp** với hai phiên đang chạy bộ Base/Lark (`CloneBase-goi1` trên nhánh `base-lark/goi1-nen-tang`, `CloneBase-goi8` trên nhánh `base-lark/goi8-quan-tri`). Đừng mở phiên mới cho gói 1 và gói 8 ở đây — **gửi bản giao việc này cho chính hai phiên đó** sau khi chúng xong phần Base/Lark, hoặc đợi gộp xong rồi mới giao.

## Bài học bắt buộc nhớ

Ngày 25/12 có hai bảng được chấm **trước** lần gộp vài phút rồi báo thiếu 31 mục vốn đã làm xong (`dashboard` chấm 16h04, gói 07 gộp 16h15; `workflow` chấm 15h17, gói 08 gộp 16h00). Hậu quả: suýt giao lại việc đã xong — đúng kiểu đã làm hỏng một lần với nhánh `module/hrm`. Vì vậy mỗi lần chấm lại bảng phải ghi **cả giờ**, và chấm **sau** khi gộp.
