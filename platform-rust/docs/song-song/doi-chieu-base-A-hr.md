# Đối chiếu tính năng Base.vn ↔ CloneBase (Node) ↔ CloneBase (Rust) — Nhóm A: Nhân sự & Công/Lương

> Phạm vi: 4 module **hrm, payroll, timeoff, attendance**.
> Nguồn tính năng Base = kho `help.base.vn` (skill `base-assistant`, `INDEX.md` + `modules/*.md`).
> Ánh xạ: hrm→base-hrm (+base-pit, +base-timesheet phần nghỉ phép); payroll→base-payroll (+base-pit);
> timeoff→base-timeoff (+phần "Nghỉ phép" của base-hrm); attendance→base-checkin (+base-timesheet, +base-schedule, +base-hourly).
>
> **Cột Node**: Có / Một phần / Thiếu (bản clone Node hiện tại `server/modules/<m>/`).
> **Cột Rust**: Có (native) / Proxy-Node / Thiếu (`platform-rust/.../<m>.rs` + `<m>/`; route không khai báo ⇒ rơi `proxy_handler` ⇒ nhờ Node).
>
> Lưu ý chung: CloneBase là bản **viết lại có chọn lọc cho một cơ quan nhà nước** (Ban QLDA ĐTXD phường Bình Quới),
> KHÔNG phải clone 1:1 toàn bộ Base.vn. Rất nhiều tính năng Base nâng cao (phần cứng chấm công, tích hợp bên thứ ba,
> app mobile, chữ ký số, biểu mẫu động…) nằm **ngoài phạm vi (OOS)** nên cả Node lẫn Rust đều Thiếu — đã ghi rõ ở cột Ghi chú.
> Vì vậy **% hoàn thiện Rust** bên dưới đo theo *mức đã port so với bản Node* (phạm vi thực tế của dự án), không phải so với toàn bộ Base.vn.

---

## hrm

| Nhóm | Tính năng (Base) | Node | Rust | Ghi chú |
|---|---|---|---|---|
| Hồ sơ nhân sự | Tạo/sửa/xem hồ sơ nhân sự, danh sách, tùy chỉnh chế độ xem | Có | Có (native) | `GET/PUT /people`, `/people/{uid}` (`hrm.rs`); 3 tầng quyền + strip trường nhạy cảm |
| Hồ sơ nhân sự | Trường "thông tin khác", trường tùy chỉnh trên hồ sơ | Có | Có (native) | `/custom-fields` CRUD (`h3.rs`) |
| Hồ sơ nhân sự | NV tự đề xuất chỉnh sửa thông tin hồ sơ | Có | Có (native) | `/changes` + `/edit-policy` (đề xuất cập nhật, duyệt/từ chối/hàng loạt) |
| Hồ sơ nhân sự | Mã chấm công / mã nhân viên, gợi ý mã | Một phần | Một phần | mã lưu trên hồ sơ; gợi ý mã chưa có |
| Hồ sơ nhân sự | Thay đổi email nhân sự | Một phần | Một phần | sửa qua `/people/{uid}`; luồng riêng của Base không có |
| Quá trình (thẻ con) | Hợp đồng, quá trình công tác, lương, khen thưởng, đào tạo | Có | Có (native) | CRUD thẻ con `contracts/work/salary/rewards/trainings` |
| Hợp đồng | Thêm/sửa hợp đồng, phân loại hợp đồng | Có | Có (native) | thẻ `contracts` + `/contract-types` |
| Hợp đồng | Nhắc hết hạn hợp đồng theo loại | Có | Có (native) | `/reminders/run` + `remind_days` theo loại |
| Hợp đồng | Mẫu hợp đồng, in hợp đồng (.docx), gửi email hợp đồng, ký số | Có | Proxy-Node / Thiếu | sinh .docx qua `/templates` ⇒ **proxy Node**; email/ký số OOS |
| Hợp đồng | Thêm quyết định nhận tuyển | Có | Có (native) | thuộc nhóm quyết định (`h4.rs`) |
| Quyết định & PTSN | Điều chuyển, bổ nhiệm/tăng lương, giảm cấp, kế hoạch phát triển, nghỉ việc, tạm nghỉ | Có | Có (native) | `/decisions` (+`/apply`,`/cancel`,`/run`), `/leaves` (tạm nghỉ/quay lại) |
| Quyết định & PTSN | Duyệt/sửa/xóa hàng loạt quyết định; SLA duyệt | Một phần | Một phần | có tạo/apply; duyệt hàng loạt + SLA chưa đầy đủ |
| Quyết định & PTSN | Mẫu in quyết định (.docx), trình ký | Có | Proxy-Node / Thiếu | in .docx ⇒ proxy; trình ký OOS |
| Nghỉ phép (trong HRM) | Xem/sửa quỹ phép năm, nhập phép từ Excel, báo cáo biến động phép | Có | Một phần | dữ liệu phép năm có (`/leaves`); quỹ/biến động chủ yếu ở module **timeoff** |
| Bảo hiểm | Chính sách bảo hiểm, gán cho nhân sự | Thiếu | Thiếu | chưa clone (OOS giai đoạn này) |
| Phúc lợi | Chính sách phúc lợi, gán cho nhân sự | Thiếu | Thiếu | chưa clone (OOS) |
| Thuế TNCN | Chính sách thuế, gán cho nhân sự; người phụ thuộc giảm trừ | Một phần | Một phần | người phụ thuộc có (`/dependents`); chính sách thuế đầy đủ ở payroll/PIT |
| Lương thành phần | Lương thành phần dạng công thức, chính sách lương, chu kỳ lương, đồng bộ Payroll↔HRM | Một phần | Một phần | lương cơ bản/thẻ lương có; công thức & đồng bộ nằm ở **payroll** |
| Giấy tờ | Loại giấy tờ, bản ghi giấy tờ nhân sự, nhắc hết hạn | Có | Có (native) | `/doc-types`, `/documents` (+bulk, +reminders) (`h4.rs`) |
| Danh mục & cấu hình | Công ty, văn phòng, phân loại nhân sự/hợp đồng, bảng thông báo | Một phần | Một phần | phân loại NV/HĐ có; công ty/văn phòng tối giản |
| Vị trí việc làm / tổ chức | Vị trí việc làm, định biên/quota, gán vị trí, báo cáo | Có | Có (native) | `/positions` (+`/quotas`,`/assign`,`/report`,`/export`) |
| Người phụ thuộc | Thêm/sửa, đăng ký giảm trừ gia cảnh, xuất | Có | Có (native) | `/dependents` (+meta, +export CSV) |
| Lịch làm việc & ca | Thiết lập lịch làm việc, ca làm việc, nghỉ lễ | Có | — | thực hiện ở module **attendance** (xem bảng attendance) |
| Quy định làm việc / vi phạm | Nhóm quy định, thêm quy định, quản lý vi phạm | Một phần | Một phần | quy định tự-cập-nhật có (`/edit-policy`); vi phạm lao động OOS |
| Thành tựu & cống hiến | Biểu mẫu giải thưởng, đề cử, trao thưởng | Thiếu | Thiếu | OOS |
| Tài khoản ảo | Thêm/gắn hồ sơ vào tài khoản ảo | Thiếu | Thiếu | OOS |
| Phân quyền | Phân quyền thao tác, truy cập văn phòng, trường nhạy cảm | Có | Có (native) | per-request + per-object + trường nhạy cảm (admin KHÔNG vượt quyền) |
| Nhập/Xuất Excel | Nhập hồ sơ từ Excel, xuất hồ sơ ra Excel/xlsx | Có | Proxy-Node | `/import`, `/import/template`, `?format=xlsx` ⇒ **proxy Node** (CSV native) |
| Mẫu in | Mẫu in hồ sơ/quyết định/PTSN (.docx), biến in | Có | Proxy-Node | `/templates/*` ⇒ proxy Node sinh .docx |
| App mobile | App Base chấm công/hồ sơ trên điện thoại | Thiếu | Thiếu | OOS |
| Bàn giao nhân sự | Bàn giao công việc người cũ → mới | Một phần | Proxy-Node | xử lý ở Node; Rust chưa port |
| Báo cáo | Báo cáo tổng hợp nhân sự, biến động nhân sự | Có | Có (native) | `/reports`, `/reports/movement` |

**Hoàn thiện Rust ước lượng: ~88%** (so với bản Node) — thiếu chính: sinh **mẫu in .docx** (hợp đồng/quyết định) còn proxy Node; **nhập Excel + xuất .xlsx** còn proxy; **bàn giao nhân sự** chưa port. (So với Base.vn toàn phần còn thiếu bảo hiểm/phúc lợi/thành tựu/tài khoản ảo/app mobile — nhưng đó là OOS của dự án.)

---

## payroll

| Nhóm | Tính năng (Base) | Node | Rust | Ghi chú |
|---|---|---|---|---|
| Chu kỳ & bảng lương | Tạo bảng lương, chu kỳ lương, khoảng thời gian áp dụng | Có | Có (native) | `/periods` CRUD + `/refresh` + `/constants` (`payroll/r_main.rs`) |
| Chu kỳ & bảng lương | Thêm/xóa nhân sự hàng loạt trong bảng lương | Có | Có (native) | `/periods/{id}/rows` (+`{row_id}` PUT/DELETE) |
| Mẫu bảng lương & công thức | Mẫu bảng lương chính/phụ, cột mặc định, công thức trong mẫu, validate | Có | Có (native) | `/templates` (+`/validate`); engine công thức `payroll/formula.rs` |
| Mẫu bảng lương & công thức | Đọc số tiền bằng chữ (in phiếu) | Có | Có (native) | `payroll/words.rs` (`so_tien_bang_chu`) |
| Nguồn dữ liệu | Lấy dữ liệu từ HRM / Timesheet / Schedule / Hourly / Overtime, trường tùy chỉnh | Có | Có (native) | `/sources`, `/periods/{id}/sources`, `/periods/{id}/sync` (`payroll/src.rs`) |
| Nhập dữ liệu | Import thêm dữ liệu vào bảng lương (preview + do), nhập từ bảng lương khác | Có | Có (native) | `/import/preview`, `/import` |
| Duyệt & hoàn thiện | Hoàn thiện, trình/duyệt/trả/mở lại, SLA người duyệt | Có | Có (native) | `/submit`,`/withdraw`,`/approve`,`/return`,`/reopen` |
| Phiếu lương | Gửi phiếu lương, xem phiếu của mình/người khác, xác nhận đã nhận | Có | Có (native) | `/send`, `/slips`, `/slips/{pid}/confirm`, `/slips-all`, `/acks`, `/remind` |
| Thắc mắc phiếu lương | NV gửi thắc mắc, trao đổi, đóng | Có | Có (native) | `/inquiries` (+messages, +close), `/slips/{pid}/inquiry` |
| Tạm ứng lương | Đề xuất ứng lương, duyệt, trừ vào kỳ | Có | Có (native) | `/advances` (+cancel/decide/deduct) |
| Thuế TNCN (PIT) | Chính sách thuế, bảng tính thuế, quyết toán, ủy quyền, thu nhập tính thuế của NV | Một phần | Một phần (native + proxy) | `/tax/settlement` (+`/authorize`), `/my/income`, `/my/tax-authorization` native; **xuất tờ khai/XML** chưa có (Base PIT đầy đủ OOS) |
| In / Xuất | In bảng lương, in phiếu lương hàng loạt/cá nhân (PDF) | Có | Có (native) | `/periods/{id}/print` native (`r_extra.rs`) |
| In / Xuất | Xuất bảng lương ra **Excel/.xlsx**; mẫu in Word/Excel | Có | Proxy-Node | `/periods/{id}/export?format=xlsx`, `/tax/settlement/export` ⇒ **proxy Node** |
| Ngân hàng | Kiểm tra & sinh **file chuyển khoản ngân hàng** | Có | Có + Proxy | `/bank-check` native; `/bank-file` ⇒ **proxy Node** (sinh tệp) |
| Phân quyền | Phân quyền thao tác trên Payroll | Có | Có (native) | kiểm quyền trong handler |
| Cấu hình | Cài đặt công thức/hằng số chung, reset | Có | Có (native) | `/config` (+`/config/reset`) |

**Hoàn thiện Rust ước lượng: ~92%** (so với Node) — thiếu chính: **xuất .xlsx bảng/tờ khai** và **sinh file ngân hàng (`bank-file`)** còn proxy Node; **quyết toán thuế/XML** (Base PIT) chưa native. Toàn bộ logic chạy lương, duyệt, phiếu, tạm ứng, in PDF đã native.

---

## timeoff

| Nhóm | Tính năng (Base) | Node | Rust | Ghi chú |
|---|---|---|---|---|
| Nhóm đề xuất | Nhóm đề xuất nghỉ phép/vắng mặt, loại nghỉ, trường tùy chỉnh, nhân bản nhóm | Một phần | Một phần | "loại nghỉ" có (`/types`); nhóm đề xuất kiểu Base + trường tùy chỉnh rút gọn theo quy chế cơ quan |
| Loại nghỉ | Tạo/sửa/xóa loại nghỉ, nghỉ theo giờ | Có | Có (native) | `/types` CRUD; nghỉ theo giờ hỗ trợ (part/portion/hours) (`timeoff/bal.rs`,`req.rs`) |
| Tạo đơn | NV tạo đơn nghỉ/nghỉ bù/vắng mặt | Có | Có (native) | `POST /requests`, `/preview` |
| Tạo đơn | Tạo hộ cho 1 người, tạo hộ hàng loạt | Có | Có (native) | `/requests` (tạo hộ), `/requests/bulk` |
| Duyệt | Duyệt / từ chối / hủy / duyệt hàng loạt | Có | Có (native) | `/approve`,`/reject`,`/cancel`,`/bulk` |
| Duyệt | Luồng duyệt: cố định / linh động / quản lý trực tiếp / có điều kiện; ủy quyền | Có | Một phần | duyệt theo thời lượng + quản lý trực tiếp (QĐ 09); luồng điều kiện/ủy quyền kiểu Base rút gọn |
| Quỹ phép | Quỹ phép năm (BLLĐ Đ.113–114), xem dữ liệu phép đang có | Có | Có (native) | `/balances`, `/balances/all`, `/summary` |
| Quỹ phép | Phép tồn / kết chuyển năm (trần phép tồn) | Có | Có (native) | `/balances/carry-over` (có `max_days`) |
| Quỹ phép | Cấp đầu năm / cộng dồn hằng tháng (lên lịch tự động) | Có | Có (native) | `/balances/accrue` (monthly/yearly); tác vụ lịch do Node chạy |
| Quỹ phép | Phép thâm niên | Một phần | Một phần | `seniority_step_years` có; chạy thâm niên theo phương pháp Base rút gọn |
| Quỹ phép | Quỹ phép tùy chỉnh theo nhu cầu | Có | Có (native) | nhiều nguồn quỹ, phân bổ theo đơn (`timeoff/fund.rs`) |
| Nghỉ bù | Chính sách nghỉ bù, cộng/thu hồi quỹ nghỉ bù (từ làm thêm giờ) | Có | Có (native) | `/comp` (+`/comp/{gid}/revoke`); nguồn từ OT module attendance |
| Thứ tự trừ quỹ | Cấu hình thứ tự trừ quỹ (tồn→năm→bù) | Có | Có (native) | cấu hình `/settings`, phân bổ lưu theo đơn |
| Nhập dữ liệu | Nhập quỹ phép từ Excel | Có | Có (native) | `/balances/import` (đọc Excel native) |
| Lịch & đồng bộ | Màn Tổng quan, lịch vắng mặt, hôm nay | Có | Có (native) | `/overview`, `/calendar`, `/today` |
| Lịch & đồng bộ | Đồng bộ Google Calendar | Có | Thiếu | OOS |
| Báo cáo | Báo cáo nghỉ phép, nhật ký biến động quỹ (ledger), xuất | Có | Có (native) | `/report`, `/ledger`, `/ledger/report` (CSV native; .xlsx có thể proxy) |
| Mẫu in | Mẫu in đơn nghỉ phép/vắng mặt (.docx), nghỉ theo giờ | Có | Proxy-Node | `/requests/{id}/docx`, `/templates/*` ⇒ **proxy Node** |
| Phân quyền | Phân quyền thao tác trên Timeoff | Có | Có (native) | kiểm quyền trong handler |

**Hoàn thiện Rust ước lượng: ~90%** (so với Node) — thiếu chính: **mẫu in .docx đơn nghỉ** (`/requests/{id}/docx`, `/templates`) còn proxy Node; **đồng bộ Google Calendar** OOS; luồng duyệt điều kiện/ủy quyền và thâm niên theo kiểu Base ở mức rút gọn. Toàn bộ quỹ phép (năm/tồn/kết chuyển/cộng dồn/bù/tùy chỉnh), trừ quỹ theo thứ tự, ledger đã native.

---

## attendance

| Nhóm | Tính năng (Base) | Node | Rust | Ghi chú |
|---|---|---|---|---|
| Chấm công | Chấm công Web | Có | Có (native) | `POST /punch` (`attendance/r_requests.rs` core) |
| Chấm công | Chấm công Mobile (GPS) + địa điểm/bán kính | Một phần | Có (native) | geofence haversine trong `engine.rs`; `/locations` |
| Chấm công | Chấm công Wifi / Face Matching / sinh trắc học | Thiếu | Thiếu | OOS (cần app mobile + phần cứng) |
| Chấm công | Máy chấm công + Base Checkin Client (push log) | Thiếu | Thiếu | OOS (phần cứng) |
| Chấm công | Chấm công hộ (proxy-punch), bổ sung log, self-claim | Có | Có (native) | `/proxy-punch`, `/proxy-punches`, khai báo/claim |
| Khai báo / bổ sung | Đề xuất khai báo chấm công (corrections), duyệt/hủy/từ chối, duyệt hàng loạt | Có | Có (native) | `/corrections` (+approve/reject/cancel) |
| Ca làm việc | Tạo/sửa ca, ca mẫu, loại ca | Có | Có (native) | `/shifts` CRUD |
| Phân ca | Phân ca thủ công/hàng loạt, sao chép tuần, xuất bản ca | Có | Có (native) | `/schedule` (PUT), `/schedule/copy-week`, `/schedule/publish` |
| Phân ca | Khóa phân ca (schedule-locks) | Có | Có (native) | `/schedule-locks` |
| Đổi/chuyển/trả ca | Đề xuất đổi/chuyển/trả ca, duyệt | Có | Có (native) | `/swaps` (+approve/reject/cancel) |
| Ca mở | Open shifts: tạo, nhận (claim), duyệt claim, hủy | Có | Có (native) | `/open-shifts`, `/open-claims` |
| Chu kỳ & công thức | Chu kỳ tính công, ngày bắt đầu chu kỳ, công thức tính công | Có | Có (native) | engine tính công/đi muộn/về sớm (`attendance/engine.rs`) |
| Bảng công (Timesheet) | Thực hiện & chốt bảng công, khóa/mở khóa, duyệt/từ chối, gửi bảng công | Có | Có (native) | `/timesheet` (+lock/unlock/approve/reject/approvals) |
| Bảng công | Tháng tổng hợp (month-summary) | Có | Có (native) | `/month-summary` |
| Tăng ca (Overtime) | Đề xuất tăng ca, duyệt/xác nhận, ghi công thực tế, thu hồi, chuyển OT→nghỉ bù | Có | Có (native) | `/overtime` (+approve/reject/cancel/revoke/actual/confirm-actual/preview); nối quỹ bù timeoff |
| Làm việc theo giờ (Hourly) | Ca theo giờ, lương theo giờ, công thức công cho ca | Một phần | Một phần | ca/giờ xử lý trong engine; "lương theo giờ" tính ở payroll; cấu hình Hourly riêng của Base rút gọn |
| Địa điểm | Cài đặt địa điểm áp dụng chấm công/phân ca | Có | Có (native) | `/locations` CRUD |
| Xác nhận công | NV xác nhận công, nhắc xác nhận | Có | Có (native) | `/confirmation(s)` (+remind, +respond) |
| Vi phạm | Thống kê đi muộn/về sớm (<30'/≥30'), vi phạm | Có | Có (native) | `/violations` (engine `latenessOf`) |
| Ghi chú không sẵn sàng | NV báo khoảng thời gian không sẵn sàng làm việc | Có | Có (native) | `/unavailability` |
| Nghỉ lễ | Tạo ngày nghỉ lễ, đồng bộ sang Schedule/Timesheet | Một phần | Một phần | nghỉ lễ dùng chung; tạo/đồng bộ kiểu Base rút gọn |
| Nhập/Xuất Excel | Nhập chấm công/công từ Excel; xuất bảng công | Có | Có + Proxy | `/import` (+`/imports`) native; xuất .xlsx có thể proxy |
| Mẫu in | Mẫu in bảng công, in bảng công | Có | Có (native) | `/timesheet/print` native |
| Meta/Cấu hình/Nhóm | Meta, settings, nhóm (groups), counts, "của tôi" | Có | Có (native) | `/meta`,`/settings`,`/groups`,`/counts`,`/my`,`/today` |

**Hoàn thiện Rust ước lượng: ~95%** (so với Node — gần như toàn bộ route đã native, không còn proxy đáng kể) — thiếu chính so với **Base**: chấm công **Wifi/Face/sinh trắc học**, **máy chấm công + Checkin Client**, **app mobile** (đều OOS phần cứng); module **Hourly** (lương/ca theo giờ) và tạo-đồng-bộ **nghỉ lễ** mới ở mức rút gọn; xuất .xlsx có thể còn nhờ Node.

---

## Tổng kết nhanh (Rust so với Node)

| Module | % hoàn thiện Rust | Khoảng trống lớn nhất của Rust |
|---|---|---|
| hrm | ~88% | mẫu in .docx (hợp đồng/quyết định), nhập Excel + xuất .xlsx, bàn giao nhân sự → còn proxy Node |
| payroll | ~92% | xuất .xlsx (bảng/tờ khai), sinh file ngân hàng, quyết toán thuế/XML → proxy/chưa native |
| timeoff | ~90% | mẫu in .docx đơn nghỉ → proxy; đồng bộ Google Calendar (OOS); luồng duyệt điều kiện/ủy quyền + thâm niên rút gọn |
| attendance | ~95% | hầu hết native; thiếu Wifi/Face/máy chấm công/app mobile (OOS phần cứng), Hourly & nghỉ lễ rút gọn, xuất .xlsx |

*Mẫu chung xuyên suốt: điểm còn phải proxy Node nhiều nhất là **sinh tài liệu nhị phân** (.docx mẫu in, .xlsx xuất, file ngân hàng). Logic nghiệp vụ lõi (CRUD, duyệt, tính công, chạy lương, quỹ phép) đã port sang Rust gần đủ.*
