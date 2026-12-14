# Phân hệ onboarding (Hội nhập – nghỉ việc) — trạng thái WAVE 4 (14/12)

## Đã xong (`crates/platform-web/src/onboarding.rs`)
- 30/30 tuyến so với Node; thêm xuất CSV `GET /api/onboarding/processes?format=csv`.
- Sửa lỗi: sửa quy trình làm mất ngày hết thử việc; bật/tắt mẫu ghi chuỗi vào cột số; % tiến độ làm tròn khác Node;
  lịch sử "thêm đầu mục" thiếu tên người được giao; đổi hạn không kiểm định dạng ngày.
- Tài khoản khách bị chặn 403; quản lý trực tiếp dự phòng trưởng/phó phòng (kể cả phòng cha).
- Sự kiện A3 (sau khi ghi CSDL, payload chỉ id/loại/người thao tác):
  `onboarding.template.{created,updated,deleted}`, `onboarding.process.{created,updated,cancelled}`,
  `onboarding.item.{created,updated,done,skipped,reopened}`.
- `tests/contract/onboarding`: 42/0 trên Node và 42/0 qua cổng Rust; `kiem-tuyen-gateway.mjs onboarding` sạch.
  Chưa kiểm: khách bị chặn, sự kiện phát sang Node, tệp đính kèm.

## Lane Nền cần làm khi gộp (`main.rs`)
1. `for (n, e) in onboarding::entities(pg.clone()) { registry.register(n, e); }`
2. Gọi `onboarding::seed_templates(&pg)` (hiện chưa được gọi; chỉ cần cho CSDL chưa có mẫu).

## [~ treo] — phụ thuộc file lane khác, giải quyết trước khi bật trong PORTED_MODULES
- Biểu mẫu thông tin cá nhân (`GET/POST items/{id}/form`) trả lỗi 400: `hrm.rs` chưa công khai hàm tạo đề xuất
  cập nhật hồ sơ. Không chép logic dữ liệu nhạy cảm sang đây. Bật khi chưa nối sẽ làm MẤT chức năng so với Node.
- Đồng bộ đầu mục theo `task.status` chỉ chạy khi mở quy trình (đối soát); Rust chưa có bộ nghe sự kiện.
- Nhắc hết thử việc hằng ngày 07:30 chưa có lịch (chạy tay: `POST /probation/run`).
- Móc nối summary / tìm kiếm / Cổng nhân viên / bàn giao chưa port.

## Lỗi lõi gặp khi thử qua cổng (lane Nền)
- CSDL mới do Node tạo: migration 6 `duplicate column name: dep_mode`, cổng không khởi động.
- `/api/auth/login` của Rust không trả `user` như Node.
Khi thử đã vòng qua trên CSDL tạm (bỏ cột trùng; đổi mật khẩu lần đầu qua Node).
