# D10 — Mẫu Thông báo In-App & Email HTML (Non-PII)

> **Mockup tương tác:** [`../../mockups/d10-notification-templates.html`](../../mockups/d10-notification-templates.html).  
> **Đối chiếu:** Tương thích `ctx.mail.layout({ title, lines, button: { label, url }, footer })` và `ctx.notify.send` trong `03-QUY-UOC-PHAT-TRIEN.md` §2.2.  
> **Ranh giới bảo mật:** Email và thông báo không bao giờ nhúng tệp mật, số CCCD, lương, hay nội dung tin nhắn riêng tư; chỉ đính liên kết nội bộ tới trang chi tiết sau khi đã đăng nhập.

## 3 Mẫu Chuẩn hóa
1. **Yêu cầu phê duyệt (`request.pending`):** Tiêu đề mã phiếu, người trình, hạn SLA, nhãn *"Thay mặt"* (nếu qua ủy quyền), nút mở phiếu.
2. **Nhắc hạn công việc / SLA (`sla.warning`):** Mốc cảnh báo 75% và quá hạn 100%, nhóm đầu việc sắp tới hạn.
3. **Bản tổng hợp đầu ngày (`daily.digest`):** Liệt kê số lượng đề xuất chờ duyệt, công việc đến hạn trong ngày, lịch họp hôm nay.
