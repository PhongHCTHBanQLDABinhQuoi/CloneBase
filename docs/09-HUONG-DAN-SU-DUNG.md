# Hướng dẫn sử dụng — dành cho cán bộ, viên chức

> Tài liệu này viết cho **người dùng**, không phải người quản trị hay người lập trình.
> Cài đặt và vận hành máy chủ: xem `04-HUONG-DAN-CAI-DAT-VAN-HANH.md`.
>
> Sắp xếp theo **việc anh chị cần làm**, không theo tên phân hệ — vì khi cần xin nghỉ phép thì
> không ai đi tìm xem nó thuộc ứng dụng nào.

---

## 1. Lần đầu đăng nhập

1. Mở trình duyệt, vào địa chỉ nội bộ của cơ quan (văn phòng cung cấp).
2. Nhập **tên đăng nhập** và **mật khẩu** do quản trị cấp.
3. Hệ thống sẽ **bắt đổi mật khẩu ngay lần đầu**. Đặt mật khẩu mới: tối thiểu 12 ký tự, có chữ hoa,
   chữ thường và số. Không dùng lại mật khẩu của hộp thư hay ngân hàng.
4. Nếu cơ quan bật **xác thực hai lớp**, làm theo hướng dẫn trên màn hình để quét mã bằng ứng dụng
   xác thực trên điện thoại. Giữ **mã dự phòng** ở nơi an toàn — mất điện thoại thì cần nó.

**Quên mật khẩu:** bấm *Quên mật khẩu* ở màn hình đăng nhập, nhập tên đăng nhập; hệ thống gửi thư
đặt lại. Không nhận được thư thì liên hệ văn phòng — **đừng nhờ người khác đăng nhập hộ**, vì mọi
thao tác đều ghi tên người đăng nhập, không phải người ngồi trước máy.

---

## 2. Việc hằng ngày

### Trang chủ (`/home`)
Thấy ngay: việc đến hạn, phiếu chờ mình xử lý, thông báo mới, lịch họp trong ngày. Các ô trên trang
chủ đều bấm vào được để đi thẳng tới việc.

### Thông báo (`/notifications`, chuông ở góc trên)
- Chuông có **số đỏ** là có việc mới. Bấm vào một thông báo sẽ mở đúng hồ sơ liên quan.
- Thông báo quan trọng (phiếu trình ký, đề xuất chờ duyệt) còn được gửi **vào hộp thư** nếu văn
  phòng đã cấu hình máy chủ thư.

### Hồ sơ cá nhân (`/profile`)
Đổi mật khẩu, đổi ảnh đại diện, xem quá trình công tác, tải giấy tờ cá nhân. Số điện thoại và ngày
sinh có thể **ẩn khỏi danh bạ** nếu anh chị không muốn hiển thị.

---

## 3. Công việc (`/tasks`)

- **Xem việc của mình:** vào *Công việc*, mặc định lọc theo người được giao là mình.
- **Nhận việc:** việc mới giao hiện ở trang chủ và trong chuông thông báo.
- **Báo tiến độ:** mở việc, đổi trạng thái (*Đang làm* → *Chờ duyệt* → *Xong*), ghi ý kiến vào ô
  bình luận, đính kèm tệp nếu cần.
- **Việc có nhiều bước nhỏ:** dùng *Danh mục việc cần làm* bên trong việc, tích từng mục.
- **Việc lặp lại** (báo cáo tuần, báo cáo tháng): `/tasks/recurring` — khai một lần, hệ thống tự tạo
  theo kỳ.
- **Xin gia hạn:** ghi rõ lý do trong bình luận rồi đề nghị người giao đổi hạn; **không tự sửa hạn**
  của việc người khác giao (hệ thống cũng không cho).

---

## 4. Xin nghỉ phép, đi công tác (`/timeoff`)

1. Vào *Nghỉ phép*, bấm **Tạo đơn**.
2. Chọn **loại** (phép năm, nghỉ ốm, việc riêng, công tác…), chọn ngày bắt đầu — kết thúc.
   Nghỉ nửa ngày thì chọn buổi.
3. Ghi lý do. Một số loại đơn yêu cầu **giấy tờ kèm theo** (giấy khám bệnh…) — hệ thống sẽ nhắc.
4. Bấm **Gửi**. Đơn đi theo đúng trình tự duyệt của cơ quan; anh chị theo dõi được đơn đang ở ai.
5. Đơn được duyệt thì những ngày đó **tự trừ vào quỹ phép** và hiện trên lịch nghỉ của phòng.

**Xem còn bao nhiêu ngày phép:** ngay đầu màn hình *Nghỉ phép*. Phép năm trước chuyển sang chỉ dùng
được đến hạn cơ quan quy định — hệ thống hiện rõ ngày hết hạn.

---

## 5. Chấm công (`/attendance`)

- **Chấm vào / chấm ra:** nút lớn ngay đầu màn hình. Chỉ chấm được khi máy đang ở **dải mạng của cơ
  quan** (nếu văn phòng đã đặt giới hạn).
- **Quên chấm công:** bấm *Giải trình*, chọn ngày, ghi lý do. Trưởng phòng duyệt thì ngày đó được
  tính lại.
- **Xem bảng công của mình:** chọn tháng; cột *Đi muộn*, *Về sớm*, *Thiếu chấm* hiện rõ từng ngày.
  Thấy sai thì giải trình ngay trong tháng, đừng để cuối quý mới nói — lúc đó bảng đã chốt.

---

## 6. Đề xuất (`/requests`)

Dùng cho mọi việc cần người có thẩm quyền đồng ý: mua sắm, sửa chữa, cấp phát, cử đi học…

1. Bấm **Tạo đề xuất**, chọn **loại đề xuất** — mỗi loại có sẵn biểu mẫu riêng.
2. Điền các trường, đính kèm báo giá hoặc tài liệu liên quan.
3. Gửi. Đề xuất chạy theo trình tự duyệt của loại đó, có **hạn xử lý từng bước**; quá hạn hệ thống
   tự nhắc.
4. Bị **trả lại bổ sung** thì sửa theo ý kiến ghi trong phiếu rồi gửi lại — không phải làm đơn mới.

---

## 7. Văn bản và trình ký (`/docs`, `/esign`)

- **Văn bản đến:** văn thư vào sổ; người được phân xử lý nhận thông báo.
- **Văn bản đi:** soạn, trình ký, **cấp số và ngày ban hành do văn thư làm sau khi ký xong** — đây
  là cố ý, để số văn bản không bị cấp trước rồi bỏ.
- **Ký điện tử:** mở hồ sơ ký, xem lại nội dung, bấm **Ký**. Đã ký thì không sửa được nội dung;
  muốn sửa phải **thay thế hồ sơ** và ký lại từ đầu.
- **Tệp đang trình ký thì không ai xóa được, kể cả quản trị** — nút xóa bị khóa. Đó là quy định,
  không phải lỗi.

---

## 8. Họp (`/meetings`, `/booking`)

- **Tạo cuộc họp:** chọn thời gian, phòng họp, thành phần. Hệ thống **báo ngay nếu trùng phòng hoặc
  trùng lịch người dự**.
- **Đặt phòng, xe, thiết bị:** `/booking`.
- **Biên bản, kết luận:** ghi ngay trong cuộc họp; kết luận giao việc được **chuyển thành công việc**
  có người chịu trách nhiệm và hạn.

---

## 9. Đánh giá, xếp loại (`/kpi`)

1. Đầu kỳ: xem **bộ tiêu chí** áp dụng cho chức danh của mình.
2. Trong kỳ: việc hoàn thành, vi phạm (đi muộn, nghỉ không phép…) được hệ thống tổng hợp tự động —
   **không phải khai lại**.
3. Cuối kỳ: mở phiếu, **tự chấm**, ghi minh chứng, bấm **Nộp**. Nộp rồi thì không sửa được.
4. Không đồng ý kết quả: bấm **Kiến nghị** trong thời hạn quy định, ghi rõ lý do.

---

## 10. Tra cứu và tệp dùng chung

- **Tìm kiếm** (kính lúp trên thanh trên cùng): tìm một lượt trong công việc, văn bản, đề xuất,
  nhân sự, tệp — **chỉ trả về những thứ anh chị có quyền xem**.
- **Kho tệp** (`/drive`): thư mục dùng chung của phòng, ban. Tệp có lịch sử phiên bản; xóa nhầm thì
  khôi phục được từ thùng rác trong thời hạn cơ quan quy định.
- **Bảng dữ liệu** (`/tables`): danh sách, sổ theo dõi do từng phòng tự lập. Có thể đặt quyền **đến
  từng dòng, từng cột** — nên một bảng dùng chung cho nhiều phòng vẫn an toàn.

---

## 11. Điện thoại và máy tính bảng

Giao diện chạy được trên điện thoại. Việc hay làm trên điện thoại: xem thông báo, chấm công, duyệt
đơn, xem lịch họp. Việc cần bàn phím (soạn văn bản, lập bảng) nên làm trên máy tính.

---

## 12. Khi gặp trục trặc

| Hiện tượng | Nên làm |
|---|---|
| Bấm nút không thấy gì | Tải lại trang (Ctrl+F5). Vẫn vậy thì báo văn phòng kèm **ảnh chụp màn hình** và **giờ xảy ra**. |
| Báo “không có quyền” | Đúng là chưa được cấp quyền đó. Liên hệ trưởng phòng đề nghị cấp, đừng mượn tài khoản người khác. |
| Không thấy hồ sơ mình biết là có | Phần lớn do **phạm vi xem theo phòng**. Nhờ người phụ trách hồ sơ chia sẻ hoặc thêm mình vào thành phần. |
| Chấm công không được | Kiểm tra máy đang nối **mạng cơ quan**. Ngoài dải mạng cho phép thì hệ thống chặn — dùng *Giải trình*. |
| Quên mật khẩu, khóa tài khoản | Sai mật khẩu **5 lần** sẽ khóa tạm **15 phút**, sau đó tự mở lại. Đợi hết 15 phút rồi thử lại, hoặc nhờ quản trị đặt lại mật khẩu. |
| Mất điện thoại có mã hai lớp | Dùng **mã dự phòng**. Không còn mã thì liên hệ quản trị — phải xác minh nhân thân. |

---

## 13. Vài điều nên nhớ

- **Mọi thao tác đều được ghi nhật ký** kèm tên người làm và thời điểm. Không dùng chung tài khoản.
- **Không đưa thông tin cá nhân của công dân ra ngoài hệ thống** — không chụp màn hình gửi qua mạng
  xã hội, không chép sang máy cá nhân.
- **Đã duyệt, đã ký, đã nộp thì không sửa được.** Đọc kỹ trước khi bấm; cần sửa thì làm đúng quy
  trình thu hồi.
- Hệ thống **không thay quy chế**. Khi màn hình và quy chế của cơ quan nói khác nhau, quy chế là
  đúng — và hãy báo lại để chỉnh phần mềm.
