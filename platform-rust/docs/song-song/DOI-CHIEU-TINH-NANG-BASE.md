# 📊 ĐỐI CHIẾU TÍNH NĂNG 29 MODULE — Rust vs Node vs Base.vn (15/12/2026)

> Thước đo "hoàn thiện như Base" cho WAVE 8+. Dò từ **help.base.vn** (skill base-assistant, 1270 bài/45 app)
> + đếm route Node + đếm route Rust. Chi tiết từng module ở `doi-chieu-base-{A,B,C,D,E}-*.md`.
> **% = mức Rust đã native so với Node** (tập tính năng cơ quan đã chọn làm). Trung bình ≈ **81%**.
>
> ⚠️ **"Như Base" KHÔNG = 100% mọi tính năng Base.** Nhiều thứ Base có là **cố ý bỏ** (OOS) cho cơ quan
> nhà nước: CA chữ ký số thật (FPT/VNPT), máy chấm công/Wifi/Face, jobsite+AI tuyển dụng, Base Review
> survey builder, bảo hiểm/phúc lợi, Google Calendar, video call. Chuẩn thực tế = **đủ 100% những gì Node
> đã làm (phạm vi cơ quan) + vài tính năng Base/Lark đáng thêm**. Node là bản đặc tả "Base" của dự án.

## Bảng tổng (xếp từ THẤP → CAO = thứ tự ưu tiên WAVE 8)
| # | Module | Rust vs Node | Khoảng trống lớn nhất (Rust còn thiếu/proxy) |
|---|---|---|---|
| 1 | **news** (Inside) | **~25%** | kênh, bình chọn, sự kiện, kiểm duyệt, trang công ty/CEO letter, Q&A+điểm, KB tri thức, phân quyền, báo cáo |
| 2 | **workflow** | **~35%** | sửa nhiệm vụ, checklist, link Request/Wework, eSign, lưu trữ, tags/followers, mẫu in, nhập Excel, báo cáo |
| 3 | **admin** (Account) | **~45%** | email SMTP, backup, API token/webhook, service account, bàn giao, usage, logo (catch-all proxy) |
| 4 | **booking** | **~55%** | rules (chế độ duyệt/giới hạn/định kỳ), batch đặt lặp, nhóm tài nguyên, đổi tài nguyên |
| 5 | **esign** (Sign) | **~58%** | **đóng dấu chữ ký/QR vào PDF**, record.pdf, cấp số, batch-sign, SLA nhắc/quá hạn |
| 6 | **goals** (OKR) | **~60%** | scoreboard, import/export, tạo việc từ KR, đánh giá mục tiêu, viewers, khóa cây, cấu hình metric |
| 7 | **requests** | **~75%** | mẫu in/QR, eSign đầy đủ, tạo việc từ đề xuất, Base-Table custom field, load-base, export-group |
| 8 | **docs** (Office) | **~75%** | in mẫu .docx, upload hàng loạt, gửi email ngoài + danh bạ |
| 9 | **meetings** | **~80%** | họp lặp lại (series), mẫu in .docx, thống kê |
| 10 | **chat** (Message) | **~85%** | (native tốt) còn: danh mục nhóm, mời qua link/QR, video call |
| 11 | **tables** (Table) | **~85%** | import parse + export .xlsx, PUT settings, form công khai |
| 12 | **citizen** ⋆ | **~85%** | tệp đính kèm, mẫu .docx, xuất Excel/CSV, tra cứu công khai, phiếu quy trình |
| 13 | **hrm** | **~88%** | mẫu in .docx HĐ/QĐ, nhập/xuất Excel, bàn giao nhân sự |
| 14 | **gpmb** ⋆ | **~88%** | nhập hồ sơ Excel, xuất .xlsx báo cáo, wf-jobs |
| 15 | **ipm** ⋆ | **~90%** | xuất .xlsx, scheduler tự động/summary/handover, tìm kiếm tổng hợp |
| 16 | **timeoff** | **~90%** | mẫu in .docx đơn nghỉ, luồng duyệt điều kiện/ủy quyền |
| 17 | **automation** | **~90%** | (engine đủ) danh mục nguồn/đích hẹp hơn Base |
| 18 | **training** ⋆ | **~90%** | render PDF chứng nhận, vài nhánh export |
| 19 | **payroll** | **~92%** | xuất .xlsx, file chuyển khoản ngân hàng, quyết toán thuế XML |
| 20 | **assets** | **~92%** | nhập Excel, ghi settings; (linh kiện/tồn kho, bảo dưỡng = OOS) |
| 21 | **delegation** ⋆ | **~95%** | ngang Node (Base không có app riêng) |
| 22 | **portal** | **~95%** | ngang Node |
| 23 | **dashboard** ⋆ | **~95%** | ngang Node/mockup |
| 24 | **attendance** | **~95%** | xuất .xlsx; (máy chấm công/Wifi/Face/mobile = OOS phần cứng) |
| 25 | **tasks** (Wework) | **~95%** | review-rating, Google Calendar sync, email reminder |
| 26 | **drive** | **~95%** | gần đủ (Base Drive vốn nhỏ) |
| 27 | **onboarding** | **~98%** | chỉ nhập Excel mỏng |
| 28 | **kpi** (Review) | **~98%** | products/catalog import; (survey builder Base = OOS, theo quy chế BQLDA) |
| 29 | **recruit** | **~99%** | ngang Node (mô hình tuyển công chức, không phải E-Hiring DN) |

⋆ = module riêng của Ban QLDA (không có bản Base; chuẩn = Node + nghiệp vụ).

## 🔑 Khoảng trống XUYÊN SUỐT (sửa 1 lần, lợi nhiều module)
1. **Sinh tài liệu nhị phân** — gần như MỌI điểm proxy còn lại rơi vào đây:
   - **.docx mẫu in**: hrm (HĐ/QĐ), timeoff, meetings, docs, citizen, requests → cần crate `docx`.
   - **.xlsx xuất/nhập**: payroll, hrm, gpmb, ipm, tables, assets, attendance, booking, goals → cần crate đọc+ghi xlsx.
   - **PDF**: esign (đóng dấu chữ ký/QR — lõi), payroll (phiếu), training (chứng nhận) → cần crate pdf.
   - **File ngân hàng**: payroll `/bank-file`.
   ⇒ **Nền thêm 3 crate dùng chung (docx/xlsx/pdf) vào Cargo.toml trước**, rồi các lane dùng.
2. **Nợ lõi** (Nền): auth `/login` trả `{user:{…}}`; migrate.rs idempotent (ADD COLUMN trùng trên DB Node); lỗi live `holidays.part`; cầu scheduler/handover cho tác vụ nền.
3. **3 module "rebuild lớn"**: news (25%), workflow (35%), admin (45%) — khối lượng lớn, nên mỗi cái 1 lane riêng.

## 🌊 Đề xuất WAVE 8 (phân đợt theo ưu tiên)
**Đợt 8.1 — hạ tầng + nợ lõi (Nền tự làm trước, mở đường cho các lane):** 3 crate docx/xlsx/pdf; auth `{user}`;
migrate idempotent; `holidays.part`.
**Đợt 8.2 — 3 module thấp nhất (mỗi module 1 lane worker):** news · workflow · admin.
**Đợt 8.3 — native hoá tài liệu + endpoint còn proxy (lane theo nhóm):** booking/esign/goals/requests/docs/meetings
+ nhóm xuất-nhập file (payroll/hrm/gpmb/ipm/tables/assets/citizen).
**Đợt 8.4 — rèn + vét** các module ≥90% cho tròn 100% vs Node.

> Mục tiêu: đưa toàn bộ 29 module **đạt 100% so với Node** (phạm vi cơ quan), không phải sao chép mọi
> tính năng Base. Khi đạt → bắt đầu phát triển thêm (như HCTH đã định hướng).
