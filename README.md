# Hệ thống Quản trị – Điều hành nội bộ
**Ban Quản lý dự án đầu tư xây dựng phường Bình Quới**

Nền tảng quản trị công việc, quy trình, nhân sự và điều hành nội bộ, xây dựng độc lập để thay thế các phân hệ Base.vn đơn vị đang sử dụng. Dữ liệu lưu trên máy chủ riêng của cơ quan.

## Khởi động nhanh
1. Cài Node.js ≥ 22.13 (khuyến nghị 24 LTS).
2. Chạy `scripts\cai-dat.bat`, sau đó `scripts\khoi-dong.bat`.
3. Tài khoản `admin` chưa có mật khẩu: chạy `node server\lien-ket-admin.js http://localhost:8080`, mở liên kết in ra (dùng một lần, hạn 24 giờ) để đặt mật khẩu, rồi đăng nhập tại `http://localhost:8080`.

## Phân hệ
| Phân hệ | Đường dẫn | Tương ứng Base.vn |
|---|---|---|
| Tổng quan, Danh bạ & Sơ đồ tổ chức | `/`, `/directory` | Account |
| Quản trị hệ thống (tài khoản, phòng ban, chức danh, phân quyền, cấu hình, ngày lễ, nhật ký, phiên, sao lưu) | `/admin` | Account |
| Công việc (dự án, giao việc, Kanban, duyệt kết quả, gia hạn, thống kê) | `/tasks` | Wework |
| Đề xuất – Phê duyệt | `/requests` | Request |
| Quy trình | `/workflow` | Workflow |
| Nghỉ phép – Công tác | `/timeoff` | Timeoff |
| Hồ sơ nhân sự | `/hrm` | HRM |
| Văn bản – Văn thư | `/docs` | (bổ sung, theo NĐ 30/2020) |
| Lịch họp – Lịch công tác tuần | `/meetings` | Meeting/Schedule |
| Bảng tin & Diễn đàn | `/news` | Inside, Square |
| Tài liệu | `/drive` | Drive |
| Đánh giá xếp loại (QĐ 09/QĐ-BQLDA-HCTH) | `/kpi` | Goal/Review |

## Tài liệu
| Tệp | Nội dung |
|---|---|
| `docs/01-KHAO-SAT-PHAN-TICH.md` | Giai đoạn 1 — khảo sát, phân tích từng phân hệ, bảng kiểm kê đến cấp chức năng con |
| `docs/01-BANG-KIEM-KE-CHUC-NANG.csv` | Bảng kiểm kê (mở bằng Excel) |
| `docs/02-THIET-KE-HE-THONG.md` | Giai đoạn 2 — kiến trúc, CSDL, API, bảo mật, phân quyền, tự động hóa, sao lưu |
| `docs/03-QUY-UOC-PHAT-TRIEN.md` | Quy ước lập trình để bổ sung module |
| `docs/04-HUONG-DAN-CAI-DAT-VAN-HANH.md` | Cài đặt, chạy dịch vụ, HTTPS, sao lưu, cập nhật, xử lý sự cố |
| `docs/06-KHAO-SAT-THUC-TE-BASE.md` | Khảo sát trực tiếp tài khoản Base đang dùng: 25 ứng dụng, cơ cấu 13 nhóm/93 người, cấu hình 12 loại đề xuất và 13 quy trình, bảng đối chiếu và danh sách cần bổ sung |
| `docs/05-VAN-DE-CAN-QUYET-DINH.md` | Các điểm quy định chưa thống nhất, phương án mặc định đang áp dụng, dữ liệu cần bổ sung |

## Cấu trúc mã nguồn
```
server/index.js            Điểm khởi động
server/core/               Lõi: CSDL, xác thực, phân quyền, nhật ký, thông báo, tệp, lịch, sao lưu, nạp module
server/modules/<id>/       Phân hệ nghiệp vụ (tự nạp)
public/                    Giao diện (không cần build)
scripts/                   Cài đặt, khởi động, sao lưu ra ổ ngoài, kiểm thử nhanh
data/                      CSDL, tệp đính kèm, bản sao lưu (tự tạo; KHÔNG chia sẻ)
```

## Kiểm thử nhanh
`npm run smoke` — khởi động hệ thống trên dữ liệu tạm, đăng nhập và gọi các API chính của từng phân hệ.
