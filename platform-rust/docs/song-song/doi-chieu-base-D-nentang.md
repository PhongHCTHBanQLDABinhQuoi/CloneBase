# Đối chiếu tính năng Base.vn — Node vs Rust (nền tảng D)

> **Cập nhật 25/12/2026:** cột Rust đã sửa theo mã nguồn (đọc tuyến khai trong `platform-web/src`, chưa gọi thử). Các con số % hoàn thiện và đoạn tổng kết viết trước đó chưa tính lại.

> Phạm vi: 9 module `recruit, onboarding, training, esign, assets, admin, delegation, portal, dashboard`.
> Nguồn chuẩn Base: `help.base.vn` (skill base-assistant, INDEX.md + file module). Với module Base không có app tương ứng (training/dashboard/delegation một phần), lấy **chuẩn = tính năng Node đang có**.
> Node = `server/modules/<m>/` · Rust = `platform-rust/crates/platform-web/src/<m>.rs` (+ thư mục con).
> Quy ước: Node = **Có / Một phần / Thiếu** · Rust = **Có (native) / Proxy-Node / Thiếu**. Route Rust trỏ `proxy_handler` = chưa viết lại, đẩy sang Node.

---

## recruit

Ánh xạ Base: **base-e-hiring** (88 bài). Lưu ý: CloneBase recruit KHÔNG sao chép mô hình tuyển dụng doanh nghiệp của E-Hiring (job board/talent pool/jobsite/parse CV) mà là **tuyển dụng công chức–viên chức** (kế hoạch–định biên, đề xuất, hội đồng, vòng thi/chấm điểm, công bố). Rust port gần như 1:1 với Node.

| Nhóm | Tính năng (Base E-Hiring) | Node | Rust | Ghi chú |
|---|---|---|---|---|
| Kế hoạch | Định biên / Kế hoạch tuyển dụng, chốt định biên | Có | Có (native) | `plans` + items + submit/approve/reject/export |
| Đề xuất | Đề xuất tuyển dụng (nhu cầu), duyệt, chuyển sang kế hoạch | Có | Có (native) | `requests` + approve/reject/to-plan |
| Chiến dịch | Tạo/sửa/xóa chiến dịch (≈ tin tuyển dụng), trạng thái, vị trí | Có | Có (native) | `campaigns`, positions, status |
| Hội đồng | Hội đồng tuyển dụng (chấm điểm) | Có | Có (native) | Base E-Hiring không có; mô hình công chức |
| Vòng/Giai đoạn | Vòng thi (rounds), tiêu chí đánh giá từng vòng, tổng hợp, chuyển vòng | Có | Có (native) | ≈ Quy trình + Tiêu chí đánh giá của Base |
| Ứng viên | Thêm/sửa/xóa, chuyển vòng (move), loại (reject), khôi phục | Có | Có (native) | reject = lý do từ chối (reasons) |
| Nhập liệu | Import ứng viên từ Excel + mẫu import | Có | Có (native) | `import` + import-template |
| Chấm điểm | Phiếu chấm (sheet) theo tiêu chí, mở lại điểm, điểm của tôi | Có | Có (native) | ≈ Form đánh giá ứng viên |
| Lịch PV | Lịch phỏng vấn, mời ứng viên, báo hội đồng | Có | Có (native) | schedules + invite + notify-council |
| Kết quả | Finalize, công bố (announce), quyết định (decide) | Có | Có (native) | announce = gửi email kết quả |
| Liên thông | Chuyển ứng viên trúng tuyển → Onboard | Có | Có (native) | transfer + onboarding-templates |
| Email | Cấu hình/gửi email ứng viên (mail_configured) | Một phần | Có (native) | Không có trình soạn mẫu email tự động như Base |
| Báo cáo | Báo cáo tuyển dụng | Có | Có (native) | `reports` |
| Bảo mật dữ liệu | Lưu giữ/ẩn danh hồ sơ (retention/anonymize) | Có | Có (native) | ngoài Base — tuân thủ PII |
| (Base-only) | Talent pool, Jobsite (TopCV/VNW/ITviec), parse CV, AI chấm CV, Zalo OA, Referral, Blacklist, Mẫu email tự động | Thiếu | Thiếu | Không thuộc nghiệp vụ công chức — bỏ qua có chủ đích |

**Hoàn thiện Rust ước lượng: 99%** — thiếu chính: không có (ngang bằng Node, các tính năng E-Hiring doanh nghiệp cố ý không làm).

---

## onboarding

Ánh xạ Base: **base-onboard** (15 bài). Rust port đầy đủ, không có route proxy.

| Nhóm | Tính năng (Base Onboard) | Node | Rust | Ghi chú |
|---|---|---|---|---|
| Quy trình mẫu | Tạo/sửa/xóa/nhân bản quy trình onboard (template) | Có | Có (native) | templates + copy |
| Đầu mục mẫu | Thêm/sửa/xóa đầu mục, sắp xếp (reorder), xem trước | Có | Có (native) | template-items + reorder + preview |
| Trường tùy chỉnh | Trường tùy chỉnh trong quy trình (form_fields) | Có | Có (native) | item form_fields |
| Hồ sơ onboard | Tạo tiến trình cho nhân viên mới, hủy | Có | Có (native) | processes + cancel |
| Thực thi đầu mục | Done / Skip / Reopen / Start / Ack, thêm đầu mục rời | Có | Có (native) | items/{iid}/* |
| Thư mời hội nhập | Nhân viên điền form hội nhập (item form GET/POST) | Có | Có (native) | gắn hrm_change_requests |
| Đồng bộ HRM | Gắn task Wework + đồng bộ hồ sơ sang HRM | Có | Có (native) | apply_task_status, change_request |
| Thử việc | Nhắc/chạy hết thử việc (probation) | Có | Có (native) | settings + probation/run |
| Phân quyền | Admin app onboard (manageOnly) | Có | Có (native) | MANAGE perm |
| Nhập Excel | Thêm hồ sơ onboard bằng Excel | Một phần | Một phần | import rời chưa đầy đủ như Base |

**Hoàn thiện Rust ước lượng: 98%** — thiếu chính: nhập Excel hàng loạt hồ sơ (như Node).

---

## training

Ánh xạ Base: **base-test** (9 bài — chỉ đánh giá/bài test). **Base KHÔNG có app Training (đào tạo/khóa học/chứng nhận) riêng → chuẩn = tính năng Node.** Rust gần đầy đủ; một số xuất bản/PDF còn đẩy proxy.

| Nhóm | Tính năng (chuẩn Node; Base Test cho phần quiz) | Node | Rust | Ghi chú |
|---|---|---|---|---|
| Kế hoạch đào tạo | Kế hoạch + đầu mục, submit/duyệt/từ chối, tạo khóa từ đầu mục | Có | Có (native) | plans + items + item→course |
| Khóa học | Tạo/sửa/xóa khóa, người chấm (graders) | Có | Có (native) | courses + graders |
| Bài học | Thêm/sửa/xóa bài học, sắp xếp, đính file | Có | Có (native) | lessons + reorder |
| Bài test (Base Test) | Quiz, ngân hàng câu hỏi, random đề, chấm | Có | Có (native) | quizzes + questions |
| Ghi danh | Ghi danh, tự ghi danh, nhắc, đồng bộ HRM | Có | Có (native) | enroll/self-enroll/remind/hrm-sync |
| Học tập | Học bài (learn), đánh dấu hoàn thành, xác nhận (ack) | Có | Có (native) | learn/{id}/* |
| Làm bài | Start/lưu đáp án/nộp attempt, chấm (grade), hàng đợi chấm | Có | Có (native) | attempts/* + grading |
| Chứng nhận | Mẫu chứng nhận + cấp (certificate), số chứng nhận | Có | Có (native) | `/enrollments/{id}/certificate` |
| Xuất bản | Xuất kế hoạch (export), báo cáo | Một phần | **Một phần** | chỉ nhánh `?format=xlsx` → proxy Node |
| Báo cáo | Thống kê đào tạo | Có | Có (native) | reports (native), vài nhánh xuất proxy |

**Hoàn thiện Rust ước lượng: 90%** — thiếu chính: render PDF chứng nhận và một vài nhánh xuất bản (còn proxy sang Node).

---

## esign

Ánh xạ Base: **base-sign** (24 bài). Rust port **máy trạng thái** nhưng `pdf.js` + `sla.js` CHƯA port; **ký chỉ COPY nguyên byte tệp cũ, chưa đóng dấu chữ ký vào PDF**. Không có route fallback → các endpoint thiếu sẽ 404.

| Nhóm | Tính năng (Base Sign) | Node | Rust | Ghi chú |
|---|---|---|---|---|
| Danh sách/phiếu | Danh sách, theo nguồn (by-source), đếm, chi tiết | Có | Có (native) | list/by-source/counts/{id} |
| Tạo trình ký | Tạo văn bản trình ký từ file nguồn | Có | Có (native) | source-files + create |
| Luồng ký | Ký (sign), duyệt, từ chối, hủy (void), hoàn tất (finalize) | Có | Có (native) | máy trạng thái lượt/lock OK |
| Đóng dấu PDF | Chèn chữ ký + QR vào PDF, trang ký | Có | **Thiếu** | Rust copy byte, chưa stamp (pdf.js chưa port) |
| Chữ ký cá nhân | Tạo/sửa/xóa chữ ký (ảnh/vẽ), mẫu | Có | Có (native) | signatures CRUD |
| Giao diện ký | Tùy biến appearance cá nhân (/appearance/me) | Có | **Thiếu** | endpoint chưa có |
| Đánh số VB | Bước cấp số văn bản (/:id/number) | Có | **Thiếu** | numberStep chưa port |
| Ký hàng loạt | batch-sign | Có | **Thiếu** | chưa port |
| Người theo dõi | Thêm/sửa watchers, người xác nhận trước ký | Có | Có (native) | watchers PUT |
| SLA | Thời hạn ký/xác nhận, nhắc, quá hạn | Có | **Thiếu** | sla.js + /sla/run chưa port (cần scheduler) |
| Nhắc | Nhắc người ký (/:id/remind) | Có | Có (native) | remind |
| Xác thực | Verify file / verify theo mã QR | Có | Có (native) | verify + verify/{code} |
| Hồ sơ ký | Bản ghi tiến trình + record.pdf | Có | **Thiếu** | /:id/record, /:id/record.pdf chưa có |
| Nhà cung cấp CKS | FPT-CA, VNPT SmartCA, Viettel, HSM Mắt Bão | Thiếu | Thiếu | chỉ "chữ ký nội bộ" (Node cũng không tích hợp CA thật) |
| Báo cáo | Báo cáo ký | Có | Có (native) | report |

**Hoàn thiện Rust ước lượng: 58%** — thiếu chính: đóng dấu chữ ký/QR vào PDF (pdf.js), bản ghi record.pdf, cấp số (number), ký hàng loạt, SLA nhắc/quá hạn, tùy biến appearance cá nhân.

---

## assets

Ánh xạ Base: **base-asset** (39 bài). Rust port rất đầy đủ; chỉ nhập Excel + ghi settings đẩy proxy.

| Nhóm | Tính năng (Base Asset 2) | Node | Rust | Ghi chú |
|---|---|---|---|---|
| Danh mục | Loại tài sản, địa điểm, nguồn/nhà cung cấp (CRUD) | Có | Có (native) | categories/locations/sources |
| Tài sản | Tạo/sửa/xóa/nhân bản, tìm kiếm & lọc, chi tiết | Có | Có (native) | assets CRUD + lookup |
| Trạng thái | Thiết lập/đổi trạng thái tài sản | Có | Có (native) | {id}/status |
| QR | Tải QR tài sản, nhãn in hàng loạt | Có | Có (native) | {id}/qr + labels |
| Khấu hao | Khấu hao, sổ TSCĐ, chốt/mở năm khấu hao | Có | Có (native) | depreciation + runs + close/reopen |
| Giao dịch | Điều chuyển/giao–nhận (moves): tạo, duyệt/xác nhận, từ chối, hủy, hoàn tất | Có | Có (native) | moves/* đầy đủ |
| Kiểm kê | Tạo kiểm kê, quét QR, phát sinh thừa, đóng/mở, đầu mục | Có | Có (native) | audits/* đầy đủ |
| Báo cáo | Tổng hợp, sổ TSCĐ, công cụ–dụng cụ, biến động | Có | Có (native) | reports/* |
| Nhập Excel | Nhập tài sản từ Excel + mẫu | Có | Proxy-Node | `/assets/import` → proxy |
| Cấu hình | Ghi cài đặt (settings PUT), mẫu in | Một phần | Proxy-Node | settings GET native, PUT proxy |
| (Base-only) | Linh kiện/tồn kho (nhập/xuất/thanh lý), bảo dưỡng, hành động tùy chỉnh, đề xuất mua | Thiếu | Thiếu | Node cũng không có — ngoài phạm vi |

**Hoàn thiện Rust ước lượng: 92%** — thiếu chính: nhập Excel tài sản và ghi cài đặt (còn proxy); không có module linh kiện/tồn kho & bảo dưỡng (Node cũng không).

---

## admin

Ánh xạ Base: **base-account** (38 bài — tài khoản/phân quyền/nhóm) + nghiệp vụ nền tảng (API/webhook, backup...). Rust port **phần lớn native**; chỉ còn vài tuyến gắn hạ tầng Node (SMTP/webhook-worker/backup/cache cấu hình) giữ proxy — xem cập nhật bên dưới.

| Nhóm | Tính năng (Base Account + nền tảng) | Node | Rust | Ghi chú |
|---|---|---|---|---|
| Tài khoản | Tạo/sửa/xóa, nhập Excel, thao tác hàng loạt (bulk) | Có | Có (native) | users + import + bulk |
| Mật khẩu | Đặt lại mật khẩu | Có | Có (native) | reset-password |
| Vô hiệu hóa | Khóa/mở trạng thái tài khoản | Có | Có (native) | {id}/status |
| 2 lớp | Đặt lại 2FA | Có | Có (native) | reset-2fa |
| Phân quyền | Vai trò (roles) CRUD, danh sách quyền | Có | Có (native) | list/create/update/delete + permissions native |
| Phòng ban | Phòng ban CRUD (≈ thiết kế tổ chức) | Có | Có (native) | create/update/delete native; **GET list → proxy** (cache cấu hình Node) |
| Vị trí/Chức danh | Chức danh/vị trí CRUD | Có | Có (native) | create/update/delete native; **GET list → proxy** (cache cấu hình Node) |
| Cài đặt chung | Thông tin tổ chức, logo | Có | Một phần | settings GET native; **PUT + logo → Proxy-Node** (bộ nhớ đệm cấu hình — CỐ Ý giữ) |
| Nghỉ lễ | Ngày nghỉ lễ CRUD + bulk + copy | Có | Có (native) | holidays/* |
| Nhật ký | Nhật ký hệ thống (audit), lịch sử đăng nhập | Có | Có (native) | audit + login-history |
| Phiên | Danh sách/thu hồi phiên đăng nhập | Có | Có (native) | sessions |
| Email hệ thống | Cấu hình SMTP, gửi thử, gửi lại | Có | Một phần | GET mail native; **PUT mail + mail/test → Proxy-Node** (SMTP ở Node — CỐ Ý giữ) |
| Sao lưu | Backup list/tạo/tải/xóa/khôi phục | Có | Một phần | list/tạo/tải/xóa native; **restore → Proxy-Node** (đóng/mở CSDL — CỐ Ý giữ) |
| API/Webhook | Service account, API token + log, webhook CRUD/test/deliveries | Có | Một phần | service-account + token + webhook CRUD/secret/deliveries native; **webhooks process/{id}/test/deliveries/{id}/resend → Proxy-Node** (worker gửi ở Node) |
| Bàn giao | Bàn giao công việc người cũ→mới (handover) | Có | Một phần | `GET /handover/logs` native; **thực hiện bàn giao → Proxy-Node** (móc nối trong module Node) |
| Sử dụng | Thống kê dung lượng/usage + export | Có | Có (native) | usage + usage/export native |

> **⚠️ CẬP NHẬT 25/12/2026 (WAVE 8.4 — NV-20):** admin **native 56/67 tuyến** (checker
> `kiem-tuyen-gateway.mjs`: rơi Node 11). 11 tuyến còn proxy đều **CỐ Ý giữ Node** (gắn hạ tầng):
> cấu hình/logo (bộ nhớ đệm `settings`), SMTP (`mail` ghi + `mail/test`), worker webhook
> (`process`/`{id}/test`/`deliveries/{id}/resend`), khôi phục sao lưu (`backups/{name}/restore`),
> thực hiện bàn giao, `api-docs`. Các dòng "Proxy-Node" cũ cho roles sửa/xóa, phòng-ban/chức-danh
> sửa/xóa, API-token/webhook CRUD, service-account, usage, backup list/tạo/tải/xóa đã **lạc hậu** —
> nay native. Nguồn chuẩn: `CON-ROI-XUONG-NODE.md`.

**Hoàn thiện Rust ước lượng: ~85%** — phần lớn native; chỉ 11 tuyến gắn hạ tầng Node cố ý giữ
(SMTP, worker webhook, bộ nhớ đệm cấu hình/logo, khôi phục CSDL, bàn giao, api-docs).

---

## delegation

Ánh xạ Base: **ủy quyền** — Base KHÔNG có app Ủy quyền riêng (rải trong Account/HRM/Request/Timeoff). **Chuẩn = tính năng Node.** Rust port đầy đủ.

| Nhóm | Tính năng (chuẩn Node) | Node | Rust | Ghi chú |
|---|---|---|---|---|
| Danh sách | Danh sách ủy quyền, lọc | Có | Có (native) | `GET /api/delegation` |
| Hiệu lực | Ủy quyền đang hiệu lực của tôi (current) | Có | Có (native) | /current |
| Tạo | Tạo ủy quyền (người ủy quyền/được ủy quyền, phạm vi, thời hạn) | Có | Có (native) | POST + validate |
| Chi tiết | Xem chi tiết | Có | Có (native) | /{id} |
| Hủy | Hủy ủy quyền | Có | Có (native) | /{id}/cancel |
| Meta | Meta (danh mục phạm vi) | Có | Có (native) | /meta |

**Hoàn thiện Rust ước lượng: 95%** — thiếu chính: không (ngang Node; có nhánh guard trỏ proxy khi bảng chưa sẵn).

---

## portal

Ánh xạ Base: **base-xspace** (Workplace/cổng ứng dụng, 19 bài) — Base Xspace thiên về workspace/calendar/dashboard. CloneBase portal mỏng hơn (trang chủ nhân viên + lịch cá nhân) → **phần lớn theo Node.** Rust port đầy đủ 1:1.

| Nhóm | Tính năng (Base Xspace / chuẩn Node) | Node | Rust | Ghi chú |
|---|---|---|---|---|
| Trang chủ | Cổng cá nhân (thông tin, hợp đồng, lương, nhắc việc) | Có | Có (native) | `GET /api/portal` + fallbacks |
| Lịch | Lịch cá nhân (calendar JSON) | Có | Có (native) | /calendar |
| Xuất lịch | Xuất iCal (.ics) | Có | Có (native) | /calendar.ics |
| Token iCal | Tạo/xem/thu hồi token iCal | Có | Có (native) | /ical-token GET/POST/DELETE |
| Feed công khai | Feed iCal theo token (public) | Có | Có (native) | /api/public/portal/ical/{token} |
| (Xspace-only) | Ghim ứng dụng, ghi chú, tài liệu, XCalendar/XMessage/XDashboard | Thiếu | Thiếu | Node không làm — nằm ở các module khác |

**Hoàn thiện Rust ước lượng: 95%** — thiếu chính: không (ngang Node; tính năng Xspace nâng cao không thuộc phạm vi portal).

---

## dashboard

Ánh xạ Base: **Base KHÔNG có app Dashboard riêng** (bảng điều khiển rải rác ở từng app / XDashboard của Xspace). **Chuẩn = tính năng Node/mockup.** Rust port đầy đủ 1:1.

| Nhóm | Tính năng (chuẩn Node) | Node | Rust | Ghi chú |
|---|---|---|---|---|
| Bảng tổng | Dashboard chính (theo quyền) | Có | Có (native) | `GET /api/dashboard` |
| Widget | Danh mục widget (personal/toàn hệ thống) | Có | Có (native) | /widgets |
| Bảng tùy chỉnh | Tạo/sửa/xóa/xem board | Có | Có (native) | /boards + /boards/{id} |
| Dữ liệu | Lấy dữ liệu board (board data) | Có | Có (native) | /boards/{id}/data |

**Hoàn thiện Rust ước lượng: 95%** — thiếu chính: không (ngang Node; chưa có thêm loại widget/nhúng Power BI/Pipedrive như XDashboard).

---

## Tổng hợp mức hoàn thiện Rust (native so với Node)

| Module | % native | Khoảng trống lớn nhất |
|---|---|---|
| recruit | 99% | — (ngang Node) |
| onboarding | 98% | nhập Excel hồ sơ |
| training | 90% | PDF chứng nhận, vài nhánh export (proxy) |
| esign | ~95% tuyến (30/31 native) | CẬP NHẬT 25/12: appearance/me, record, record.pdf, batch-sign, SLA đã native; chỉ còn `/{id}/number` proxy (WAVE 8.5 GAP-E3) + chất lượng đóng dấu chữ ký/QR vào PDF |
| assets | 92% | nhập Excel, ghi settings (proxy — cache cấu hình, CỐ Ý giữ) |
| admin | ~85% (56/67 native) | CẬP NHẬT 25/12: chỉ 11 tuyến gắn hạ tầng Node cố ý giữ (SMTP, worker webhook, cache cấu hình/logo, restore CSDL, bàn giao, api-docs) |
| delegation | 95% | — (ngang Node) |
| portal | 95% | — (ngang Node) |
| dashboard | 95% | — (ngang Node) |

*Lưu ý: % là mức Rust đã port native so với tập tính năng Node hiện có, KHÔNG phải so với toàn bộ Base.vn. Các app Base doanh nghiệp (talent pool, jobsite, linh kiện/tồn kho, CA chữ ký số thật...) cố ý không nằm trong phạm vi khối nhà nước.*
