# Đặc tả D1: Công việc & Dự án (`tasks`)

> **Phân hệ:** `tasks` (Quản lý công việc, Dự án, Ma trận Eisenhower, Gantt) · **Đích triển khai:** `platform-rust` (`mod-tasks`)  
> **Đối chiếu:** Kế thừa đầy đủ `89` tuyến Node đợt 3 (`config`, `deps` FS/SS/FF/SF, `hours-report`, `labels`, `matrix`, `milestones`, `recurring`, `report`, `team`, `templates`, `views`, `bulk`, `import`, `checklist`, `projects`, đề nghị gia hạn có duyệt, đánh giá chất lượng hoàn thành cho KPI).  
> **Ranh giới bảo mật:** Toàn bộ công việc kiểm tra quyền 2 lớp + per-object (`tasksService.canView`). Không chứa dữ liệu công dân/lương trong tiêu đề thông báo công khai.

---

## 1. Luồng nghiệp vụ & Điểm cảm hứng Lark (Lark Tasks)

1. **Đa góc nhìn công việc trên cùng dữ liệu:** *Danh sách nhóm việc*, *Kanban*, *Gantt phụ thuộc (FS/SS/FF/SF)*, *Ma trận Eisenhower (Khẩn / Quan trọng)*, *Lịch tháng*, và *"Nhân viên của tôi"*.
2. **Chu trình giao & nghiệm thu chặt chẽ theo Ban QLDA:**
   - Giao việc bắt buộc có **1 người chủ trì**, sản phẩm đầu ra, hạn hoàn thành, dự án/nhóm việc.
   - Đổi hạn phải gửi **Đề nghị gia hạn → Người giao duyệt** (không sửa lén ngày để giữ trung thực điểm KPI).
   - Hoàn thành việc: nhập % tiến độ, báo cáo kết quả, trình người giao **duyệt & chấm chất lượng**.
3. **Bộ trạng thái D1 đầy đủ:** Danh sách có bộ lọc đã lưu (`views`) + sắp xếp + thao tác hàng loạt (`bulk`); Ngăn chi tiết công việc (checklist, phụ thuộc, gia hạn, duyệt hoàn thành); Form tạo/sửa; Trạng thái rỗng; Lỗi tải/403; Loading skeleton; Responsive `≤ 768px` kèm thẻ duyệt hoàn thành/gia hạn nhanh.

---

## 2. Trường dữ liệu & API chính

- **Tuyến API kế thừa đầy đủ cho Rust (`PORTED_MODULES=tasks`):**
  - Tác vụ: `GET/POST /api/tasks`, `GET/PUT/DELETE /api/tasks/:id`, `POST /api/tasks/bulk`, `POST /api/tasks/import`, `PUT/DELETE /api/tasks/checklist/:cid`.
  - Mở rộng: `GET/PUT /api/tasks/config`, `GET/POST /api/tasks/deps`, `GET /api/tasks/hours-report`, `GET/POST /api/tasks/labels`, `GET /api/tasks/matrix`, `GET /api/tasks/milestones`, `GET/POST /api/tasks/recurring`, `GET /api/tasks/report`, `GET /api/tasks/team`, `GET /api/tasks/templates`, `GET/POST /api/tasks/views`, `GET/PUT/DELETE /api/tasks/projects/:id`.
  - Phê duyệt: `POST /api/tasks/:id/extend-request`, `POST /api/tasks/:id/extend-decide`, `POST /api/tasks/:id/submit`, `POST /api/tasks/:id/review`.
