# Đặc tả D1: Quy trình nghiệp vụ (`workflow`)

> **Phân hệ:** `workflow` (Quy trình từng bước dạng bảng/luồng, SLA từng giai đoạn) · **Đích triển khai:** `platform-rust` (`mod-workflow`)  
> **Đối chiếu:** Tạo phiếu theo mẫu quy trình, các bước tuần tự/rẽ nhánh điều kiện, kéo ngược (`rollback`), đánh dấu thất bại (`fail`), nhãn, lưu trữ phiếu, mẫu in, thống kê phễu & thời gian xử lý từng bước, liên kết `tables` & `automation`.  
> **Trạng thái D1:** Danh sách phiếu theo phễu giai đoạn + lọc/sắp xếp; Chi tiết phiếu & thanh các bước; Form tạo phiếu; Trạng thái rỗng; Lỗi thiếu trường bắt buộc bước; Loading skeleton; Thẻ chuyển bước nhanh trên mobile ≤ 768px.

## Đường dẫn API chính
- `GET/POST /api/workflow/templates`, `GET/POST /api/workflow/jobs`, `GET/PUT /api/workflow/jobs/:id`, `POST /api/workflow/jobs/:id/advance|rollback|fail`, `GET /api/workflow/stats`.
