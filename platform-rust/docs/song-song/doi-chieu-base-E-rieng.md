# Đối chiếu tính năng — nhóm E: module RIÊNG của Ban QLDA (citizen/gpmb/ipm)

> 3 module này **KHÔNG có bản Base** để so. Chuẩn "hoàn thiện" = **đủ endpoint Node + đúng nghiệp vụ**
> của Ban (Tiếp công dân, Giải phóng mặt bằng, Quản lý dự án đầu tư). Dò từ route Node + đối chiếu Rust
> (native vs còn proxy sang Node). 15/12/2026.

## citizen — Tiếp công dân & Đơn thư (Node 48 route)
| Nhóm | Tính năng | Node | Rust | Ghi chú |
|---|---|---|---|---|
| Lịch tiếp CD | schedules CRUD + generate | Có | **Native** | |
| Tiếp công dân | receptions CRUD, tạo đơn từ lượt tiếp | Có | **Native** | |
| Đơn thư | petitions CRUD, action, assign, deliveries, followups, check-duplicates | Có | **Native** | lõi đã native |
| Báo cáo/TK | reports, overview, deadline-preview | Có | **Native** | |
| Cấu hình | GET /config | Có | **Native** | |
| Nhắc hạn | jobs/deadlines (chạy tay) | Có | **Native** | scheduler tự động 07:30 còn Node |
| **Tệp đính kèm** | POST /:kind/:xid/files, DELETE /files | Có | **Proxy-Node** | cần lib tệp |
| **Mẫu .docx** | templates CRUD/download/vars, docdata, docx/:kind | Có | **Proxy-Node** | cần lib docx |
| **Xuất Excel/CSV** | petitions/receptions/reports/export | Có | **Proxy-Node** | cần lib xlsx |
| **Tra cứu công khai** | /lookup, /tra-cuu.js, /projects | Có | **Proxy-Node** | Node giữ cache settings |
| **Cấu hình (ghi)** | PUT /config | Có | **Proxy-Node** | tránh lệch cache Node |
| **Phiếu quy trình** | petitions/:id/workflow | Có | **Proxy-Node** | Rust kiểm quyền, Node tạo phiếu |

**Hoàn thiện Rust ước lượng: ~85%** — thiếu chính: tệp đính kèm, mẫu .docx, xuất Excel/CSV, tra cứu công khai, PUT config, phiếu quy trình.

## gpmb — Bồi thường, Giải phóng mặt bằng (Node 22 route)
| Nhóm | Tính năng | Node | Rust | Ghi chú |
|---|---|---|---|---|
| Hồ sơ | cases CRUD, plan, steps/:key, workflow | Có | **Native** | gating PII chặt hơn Node |
| Chi trả | payments POST/DELETE | Có | **Native** | khóa tuần tự, ≤ phương án |
| Tệp | cases/:id/files POST/DELETE | Có | **Native** | chặn xóa tệp đang trình ký |
| Báo cáo | report | Có | **Native** | gating số tiền theo quyền finance |
| Cấu hình | settings, catalogs, options | Có | **Native** | |
| Danh mục | meta | Có | **Native** | |
| **Nhập Excel** | import/template, import/preview, import/commit | Có | **Proxy-Node** | cần lib đọc xlsx |
| **Báo cáo xlsx** | report?format=xlsx | Có | **Proxy-Node** | kiểm quyền ở Rust rồi chuyển |
| **wf-jobs** | /wf-jobs | Có | **Proxy-Node** | tác vụ nền workflow |

**Hoàn thiện Rust ước lượng: ~88%** — thiếu chính: nhập hồ sơ từ Excel, xuất .xlsx báo cáo, wf-jobs.

## ipm — Quản lý dự án đầu tư (Node 63 route)
| Nhóm | Tính năng | Node | Rust | Ghi chú |
|---|---|---|---|---|
| Dự án | projects CRUD, legal (+template), progress, decisions, milestones | Có | **Native** | |
| Nhà thầu | contractors CRUD + reviews | Có | **Native** | |
| Gói thầu | packages CRUD + result | Có | **Native** | |
| Hợp đồng | contracts CRUD + amendments + guarantees | Có | **Native** | gating số tiền |
| Giải ngân | disbursements CRUD | Có | **Native** | |
| Kế hoạch vốn | capital/plans CRUD + summary | Có | **Native** | |
| Báo cáo | reports catalog/disbursement/monitoring, notes, monitor-columns | Có | **Native** | |
| Nhắc hạn | reminders/run (chạy tay) | Có | **Native** | scheduler tự động còn Node |
| Cấu hình | settings, catalogs, options | Có | **Native** | |
| **Xuất .xlsx** | báo cáo dạng xlsx | Có | **Proxy-Node** | cần lib xlsx |
| **Tổng hợp/bàn giao** | summary, search toàn cục, handover khi nghỉ việc | Có | **Node** | hook nền Node |
| Thống kê gpmb | out.gpmb (đọc bảng gpmb_*) | Có | **Native (SQL)** | khóa bước mặc định |

**Hoàn thiện Rust ước lượng: ~90%** — thiếu chính: xuất .xlsx, scheduler tự động + summary/handover (hook nền), tìm kiếm tổng hợp.

---
### Tổng nhóm E
3 module riêng đều **lõi nghiệp vụ đã native** (~85–90%). Khoảng trống chung = **xuất/nhập file (xlsx/docx), tệp đính kèm, tra cứu công khai, tác vụ nền (scheduler/handover)** — cùng nhóm nợ với các module Base khác (cần lib xlsx/docx + cầu scheduler). Không có "tính năng Base" nào thiếu vì đây là module đặc thù của Ban.
