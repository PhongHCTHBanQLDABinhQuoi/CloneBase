# LUẬT CHUNG — tám gói đạt mức Base / Lark

*Mọi gói trong thư mục này đều theo luật dưới đây. Đọc hết trước khi làm.*

## Nguyên tắc: làm TRỌN chức năng, không làm lẻ
Trước đây việc được chia theo "việc lẻ", nên chức năng nào cũng dở dang. Từ đây mỗi gói nhận
**trọn một mảng nghiệp vụ** và phải làm cho **chạy được đầu-cuối**, không để lại mảnh.

Một chức năng chỉ được tính là **XONG** khi đủ cả sáu:

| | Hạng mục | Nghĩa là |
|---|---|---|
| 1 | **Máy chủ Rust** | Tuyến có thật trong `platform-rust/crates/platform-web/src/`, không phải để Node đỡ. |
| 2 | **Phân quyền 2 lớp** | Kiểm theo yêu cầu **và** theo từng bản ghi. Admin `*` **không** vượt quyền thực thể đã đăng ký. |
| 3 | **Giao diện** | Màn hình trong `platform-rust/web/src/`, dùng được bằng bàn phím, chạy được ở bề rộng 375px. |
| 4 | **Kiểm thử** | Ca đơn vị Rust cho phần nghiệp vụ; ca hợp đồng nếu đụng tuyến sẵn có. |
| 5 | **Đối chiếu Node↔Rust** | `scripts/ra/ra-check.ps1 <phân hệ>` đạt `N/N`. Thêm ca mới vào `<phân hệ>-inputs.jsonl` cho tuyến mới. |
| 6 | **Thử thật** | Tự dựng bản mẫu riêng, đăng nhập đúng vai, bấm qua hết luồng. Không chỉ gọi API. |

**Không được giao nộp "đã làm giao diện, máy chủ để sau".** Thiếu một trong sáu mục là chưa xong;
nếu thật sự không làm nổi thì ghi rõ vào báo cáo là **chưa xong** kèm lý do, đừng báo xong.

## Lấy danh sách việc ở đâu
`platform-rust/docs/giao-dien/BASE-LARK-CON-THIEU.md` — 239 mục gom từ mục §4 của 28 bảng đối chiếu,
xếp theo mức cần (Cao / Vừa / Thấp) kèm cột "cần gì" (chỉ giao diện / cần máy chủ / phụ thuộc Node).
Chi tiết từng mục nằm ở mục §4 của `platform-rust/docs/giao-dien/<phân hệ>.md`.

**Việc đầu tiên: kiểm lại xem mục đó đã có người làm chưa.** Tài liệu lập ngày 25/12 và từ đó đã có
nhiều đợt gộp — một số mục mức Cao **đã xong rồi** (duyệt nhanh trong thông báo, quên mật khẩu,
Kanban quy trình, xem trước PDF). Làm lại là mất công và đẻ ra mã trùng. Kiểm trong mã trước, rồi
cập nhật lại tài liệu cho đúng.

## Thứ tự trong mỗi gói
Mức **Cao** trước, hết Cao mới sang **Vừa**, hết Vừa mới sang **Thấp**. Trong cùng một mức thì làm
cái nào **đã có API chỉ thiếu giao diện** trước, vì rẻ nhất.

## Không sao chép
Chỉ lấy **ý tưởng chức năng** của Base/Lark rồi tự làm theo ngôn ngữ thiết kế của hệ thống này
(`platform-rust/DESIGN.md`). **Không** chép mã, chép giao diện, chép chuỗi chữ, chép biểu tượng,
**không** dùng tên thương hiệu của họ trong sản phẩm.

## Cấm
- **KHÔNG gọi cổng 8080/8081** — hệ thống thật đang chạy trên cơ sở dữ liệu thật.
- **KHÔNG chạm** `.env`, `data/`, `data-demo/` của người khác, `migrations/0007_assets.sql`.
- **KHÔNG nới quyền** để chạy cho xong. Tệp đang trình ký khóa xóa kể cả admin.
- **KHÔNG bịa dữ liệu**, không thêm phụ thuộc mới, không `push --force`, không viết lại lịch sử Git.
- **KHÔNG đưa danh tính thật** (họ tên, tên đăng nhập, số điện thoại, căn cước) vào mã, tài liệu hay
  báo cáo — kho này **công khai** trên GitHub.
- Thiếu tuyến máy chủ thì **ghi vào** `docs/giao-dien/THIEU-API.md`, đừng giả vờ ở giao diện.

## Mốc phải giữ
Rust **23 + 291 đạt, 0 hỏng** · hợp đồng **0 hỏng** · `npm run build` sạch · GATE phân hệ đã đụng `N/N`.

## Giao nộp
Mỗi gói một nhánh riêng, `git push -u origin <nhánh>`, **KHÔNG tự gộp `main`**.
Báo cáo: từng mục — đã có sẵn / đã làm / chưa làm và vì sao; con số kiểm thử; và cập nhật lại
`BASE-LARK-CON-THIEU.md` cho khớp thực tế.
