# Base công bố API công khai cho 23+ sản phẩm — và tôi chưa đọc cái nào

Ghi 29/12/2026, sau khi HCTH hỏi **"bạn đã reverse engineering xong hết chưa, cái này quan
trọng nhất"**.

Câu trả lời: **chưa**, và đây là chỗ sai nặng nhất của cách làm cũ.

## Tôi đã làm gì suốt buổi

Đọc **giao diện** Base: mở trang cài đặt, đọc nhãn nút, đoán ra mô hình. Kết quả là **năm
lần** nói thiếu một thứ mà hoá ra đã có, một lần ghi sai vào tệp nguồn, và danh sách "thiếu
so với Base" phần lớn do tôi đoán.

## Cái lẽ ra phải đọc

`help.base.vn/.../63000258324-base-public-api` liệt kê tài liệu API công khai, đặt trên
Postman, **không cần đăng nhập, không có dữ liệu của cơ quan nào**:

| Sản phẩm | Tài liệu |
|---|---|
| Account | `documenter.getpostman.com/view/1623302/T1Dv6u6m` |
| Wework | `.../view/1345096/SztA68Az` |
| **Workflow** | `.../view/1345096/SWE84Hd1` |
| **Request** | `.../view/1345096/SzzheyWQ` |
| Goal | `.../view/11329832/TzecE5zg` |
| Inside | `.../view/14010308/2s93CKPZyM` |
| **Office** (văn bản) | `.../view/14010308/UUy4d5eu` |
| Meeting | `.../view/1345096/2sA3kbfy2n` |
| Booking | `.../view/14010308/2s93K1oKD6` |
| Square | `.../view/1345096/2sAXqs83S8` |
| E-Hiring | `.../view/30137628/2sAYdipA2D` |
| **HRM** | `.../view/30137628/2sB3HoneRk` |
| Checkin | `.../view/8031761/TW6upp88` |
| Onboard | `.../view/11743220/2s9Ykoeh6n` |
| Timeoff | `.../view/1345096/UyrHftXj` |
| Payroll | `.../view/12068719/2s8YRmGrgf` |
| Schedule | `.../view/11743220/2s9Ykocgfc` |
| Overtime | `.../view/25866349/2sA3XTfft2` |
| Finance, Expense, Income, Asset, Bankfeed | `.../view/26402107/2s9YsGiYxE` |
| Service | `.../view/24787730/2sB2cYcfdo` |
| **Table** | `.../view/1345096/2sB3QCSYsG` |
| CRM | `basecrm-standard.apidocs.rework.site` |

Đây là **hợp đồng API do chính Base công bố**: endpoint, tham số, trường dữ liệu. Nó nói
thẳng mô hình dữ liệu, không phải suy từ nhãn nút.

## Vì sao đọc giao diện là sai phương pháp

Giao diện chỉ cho thấy phần Base **chọn hiển thị** cho vai trò đang đăng nhập, trên cấu
hình của riêng cơ quan đó. Nó không cho thấy trường nào tồn tại mà cơ quan này không dùng,
quan hệ giữa các thực thể, hay ràng buộc. API thì có.

Thêm nữa: đọc giao diện tenant thật của Ban **kéo theo dữ liệu riêng**. Đo thử 29/12:
`read_network_requests` trên một trang quản trị trả về 80 request thì ~75 là tệp đính kèm
tin nhắn riêng và tên tài khoản cán bộ, **không một request nào** về thứ tôi định đo.
Widget chat phủ mọi trang. Vừa không hiệu quả vừa phơi tài liệu nội bộ.

→ **Quy tắc: đo Base bằng API công khai + tài liệu chính thức. Tenant thật chỉ để kiểm
chứng một điểm cụ thể mà tài liệu không nói, và chỉ trên trang cấu hình.**

## Phần liên-app, chưa đo một chữ nào

`api-webhook.md` còn cho thấy Base nối các app bằng webhook theo từng cặp:

Request→Workflow · Request→Wework · Request→Request · Request→HRM (hợp đồng lao động) ·
Request→HRM (phát triển sự nghiệp) · Wework→Request · Wework→Workflow · Wework→Wework ·
Wework→Onboard · Workflow→Request · Workflow→Wework · E-hiring→Onboard · E-hiring→Request ·
E-hiring→Wework · E-hiring→Workflow · Meeting→Wework · Work+→Goal (checkin tự động)

Đây chính là thứ làm Base thành **nền tảng** chứ không phải 42 app rời. CloneBase có
`automation` nhưng tôi **chưa đối chiếu** nó với bộ cặp này.

Ba trường hợp ánh xạ dữ liệu mà tài liệu nhắc đi nhắc lại ở mọi cặp:
1. Trường hệ thống
2. Nhóm người liên quan (`username`, `creator_username`…)
3. **Trường tuỳ chỉnh (Customfields)** — luôn là trường hợp riêng

## Việc phải làm, theo thứ tự

1. **Workflow API** — động cơ tôi đang clone, đọc trước
2. **Account API** — người dùng, vai trò, tổ chức; dính thẳng việc đa đơn vị đang làm
3. **Request, Office, HRM, Table API**
4. **Bộ cặp webhook** — đối chiếu với `automation` của CloneBase
5. Các app còn lại

Mỗi mục ra một bảng đối chiếu **có dẫn nguồn từng dòng**, không có dòng nào do đoán.
