# API thiếu hoặc trả lỗi — phát hiện khi dựng giao diện

> Antigravity ghi vào đây thay vì bịa dữ liệu; phiên Claude Nền xử lý phía máy chủ.

| Phân hệ | METHOD đường dẫn | Đã gửi gì (tóm tắt) | Kết quả (mã lỗi, lời báo) | Cần cho chức năng nào |
|---|---|---|---|---|
| hrm | GET /api/hrm/meta (chưa có) | — | Không có tuyến trả cờ quyền cấp phân hệ; FE đang mượn `can_manage` của GET /decisions và `can_review` của GET /changes | Hiện/ẩn thẻ Danh mục, Giấy tờ, nút quản lý vị trí |

## delegation (Ủy quyền)

| METHOD đường dẫn | Hiện trạng | Cần cho chức năng nào |
|---|---|---|
| GET /api/delegation?format=csv\|xlsx | Rust chưa tự xuất, chuyển tiếp sang Node | Nút Excel/CSV (tắt Node thì lỗi) |
| (nền) `delegation.start_notice` và thẻ tổng quan | Vẫn chỉ chạy ở Node | Nhắc người nhận khi ủy quyền đặt trước bắt đầu hiệu lực |

## gpmb
- `POST /api/gpmb/import/preview` và `/commit`: không đặt `DefaultBodyLimit` → mặc định axum 2 MB (đọc mã, chưa gọi thử); bản Node nhận 5 MB. Giao diện tạm giới hạn tệp .xlsx 1,4 MB.

## citizen
| METHOD đường dẫn | Tình trạng | Ảnh hưởng ở giao diện |
|---|---|---|
| GET /api/citizen/{petitions,receptions,reports}/export · PUT /api/citizen/config · DELETE /api/citizen/files/{fid} · POST /api/citizen/petitions/{id}/workflow | Rust chuyển tiếp sang Node | Xuất sổ/báo cáo, lưu cấu hình, xóa tệp, tạo phiếu quy trình (tắt Node thì lỗi) |
| GET /api/files/{id} (tệp đơn/lượt tiếp) | Lõi Rust chưa có luật `canViewFile` (TODO trong citizen/mod.rs), đang dựa vào Node | Khi port /api/files phải giữ: tệp bản ghi bí mật chỉ người được xem danh tính mới tải |
| PUT /api/citizen/receptions/{rid} | Không khôi phục số CCCD che của người đại diện (đơn thư thì có) | Giao diện khóa sửa danh sách người đại diện khi số đang che |

## ipm (Dự án đầu tư) — lane FE2

| Phân hệ | METHOD đường dẫn | Đã gửi gì (tóm tắt) | Kết quả (mã lỗi, lời báo) | Cần cho chức năng nào |
|---|---|---|---|---|
| ipm | GET /api/ipm/projects/{id} | — (đọc mã) | `perms` không có cờ xem/bình luận/đính kèm per-object; quản trị chỉ có `*` thấy tab "Trao đổi & tệp" nhưng bị từ chối | Ẩn tab tệp, trao đổi đúng quyền |
| ipm | PUT /api/ipm/disbursements/{id} | đổi `pay_date`, không gửi `plan_year` (đọc mã) | Giữ `plan_year` cũ thay vì theo năm ngày mới — cần xác nhận có đúng ý | Sửa lần giải ngân |
| ipm | GET /api/ipm/reports/disbursement | `unit=1000000` (đọc mã) | JSON vẫn trả đồng, `unit` chỉ áp dụng cho xlsx | Xem báo cáo theo triệu đồng |

## assets (lane FE2)

- `GET /api/assets/audits/{aid}`: `perm` chỉ có `work`, `manage`; thiếu cờ `close` (backend cho quản lý HOẶC tổ trưởng chốt). FE đang hiện nút Chốt theo `manage` hoặc (`work` và `leader_id` = tôi). Đề nghị trả `perm.close`.
- `GET /api/assets/{id}`: chưa có cờ theo từng nghiệp vụ biên bản (cấp phát/điều chuyển/thu hồi/sửa chữa/thanh lý); FE hiện theo `perm.manage` + tình trạng, backend vẫn kiểm lại.
- Còn chuyển tiếp Node (cần Node chạy): `POST /api/assets/import`, `PUT /api/assets/settings`, mọi `?format=csv|xlsx`, QR `?format=png`.
- Chưa có tuyến tìm tài sản gọn cho ô chọn: form biên bản nạp tối đa 1000 tài sản từ `GET /api/assets?size=1000`.
