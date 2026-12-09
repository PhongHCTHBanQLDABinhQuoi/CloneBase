# Đặc tả D1: Văn bản – Văn thư theo Nghị định 30/2020 (`docs`)

> **Phân hệ:** `docs` (Văn bản đến, Văn bản đi, Hồ sơ lưu trữ NĐ 30/2020) · **Đích triển khai:** `platform-rust` (`mod-docs`)  
> **Đối chiếu:** Kế thừa nghiệp vụ khu vực công trong `07-RA-SOAT-DOI-CHIEU-BASE.md` & `08-DOI-CHIEU-CHUC-NANG-CHI-TIET.md` (độ khẩn/mật theo cấp, hạn xử lý văn bản đến, bút phê Lãnh đạo, duyệt cấp số văn bản đi, văn bản thay thế/hết hiệu lực, chỉ xem & dấu chìm văn bản mật, lập hồ sơ lưu trữ, nộp lưu, mượn–trả hồ sơ, gửi email, mẫu in Word, ký hàng loạt).  
> **Ranh giới bảo mật:** Văn bản mật phải kiểm tra quyền nghiêm ngặt ở backend, không lưu nội dung mật vào nhật ký tìm kiếm hay thông báo; mockup chỉ sử dụng mã văn bản giả lập non-PII.

---

## 1. Luồng nghiệp vụ & Điểm cảm hứng Lark
- **Văn bản đến:** Văn thư vào sổ → Chuyển Lãnh đạo bút phê → Giao phòng/người chủ trì xử lý (liên kết `tasks` theo `source_type = 'docs_incoming'`) → Theo dõi hạn xử lý.
- **Văn bản đi:** Soạn thảo dự thảo → Trình duyệt & xin cấp số (`docsService.reserveNumber`) → Ký ban hành (`esign`) → Đánh dấu văn bản thay thế/hết hiệu lực → Lưu sổ đăng ký.
- **Lưu trữ NĐ 30/2020:** Lập hồ sơ công việc → Nộp lưu kho cơ quan → Quy trình mượn – trả hồ sơ lưu trữ.
- **Bộ trạng thái D1:** Danh sách văn bản đến/đi có lọc theo độ khẩn/trạng thái/sổ + sắp xếp; Chi tiết văn bản kèm khung bút phê & lịch sử sửa sau ban hành; Form vào sổ/trình cấp số; Trạng thái rỗng; Lỗi trùng số hiệu/403 văn bản mật; Loading skeleton; Thẻ bút phê/duyệt cấp số nhanh trên mobile ≤ 768px.
