# GÓI 4 — Chấm công, Nghỉ phép, Lương, Mục tiêu, KPI

**41 mục** (`payroll` 11 · `goals` 10 · `attendance` 7 · `timeoff` 7 · `kpi` 6) — trong đó **1 mức Cao**.
Gói nhiều mục nhất, nhưng phần lớn là mức Vừa và Thấp. Đọc `00-LUAT-CHUNG.md` trước.
Nhánh: `blk/cham-cong-luong`.

    git -C "D:\code banqlda\CloneBase" worktree add -b blk/cham-cong-luong "D:\code banqlda\CloneBase-blk4" main

## CẢNH BÁO: lương là dữ liệu nhạy cảm nhất hệ thống
Không ai được xem bảng lương của người khác ngoài người có quyền rõ ràng. Mọi màn hình, mọi kết xuất,
mọi con số tổng ở gói này phải tính **sau khi đã lọc theo quyền của người gọi** — kể cả con số tổng,
vì chính con số tổng đã tiết lộ có bao nhiêu bản ghi mà họ không được xem.

## Mức Cao
1. **Mở danh sách bằng chứng ngay từ dòng tiêu chí KPI** — bấm vào điểm là ra danh sách việc đúng hạn /
   trễ hạn, lượt điểm danh họp. Hiện chấm điểm KPI mà **không xem được căn cứ**, nên người bị chấm
   không phản biện được. Cần máy chủ trả danh sách bằng chứng theo từng tiêu chí.

## Mức Vừa — những cái đáng làm nhất
Xem §4 của `payroll.md`, `goals.md`, `attendance.md`, `timeoff.md`, `kpi.md`. Ưu tiên:
- Lịch công tháng của `attendance` hiện là **bảng theo dòng** chứ không phải **lưới tuần**; bấm một
  ngày chưa mở hộp chi tiết ngày.
- Quỹ phép và mạch duyệt nghỉ của `timeoff`.
- Cây mục tiêu và liên kết mục tiêu ↔ công việc của `goals`.

## Lưu ý kỹ thuật
Nhiều tuyến ở nhóm này trả **mảng phẳng có chặn cứng** (ví dụ `/reports?by=detail` chặn 5000). Thêm
chức năng mà vẫn im lặng cắt dữ liệu là làm người dùng tin sai. Hễ cắt thì phải trả cờ và **nói rõ
trên màn hình**: "đang hiện 500 trên tổng 1.234 — hãy lọc hẹp lại".
