-- Dòng 480 — ĐƯỜNG NỐI SỐNG với máy chấm công: máy (hoặc phần mềm đi kèm máy) tự ĐẨY từng lần quẹt
-- lên máy chủ, thay vì phải xuất tệp rồi người mang vào nhập tay.
--
-- Chỉ lưu SHA-256 của khóa thiết bị (`key_hash`) — khóa thật hiện ĐÚNG MỘT LẦN lúc tạo/cấp lại, giống
-- cách làm của mã đăng ký lịch ở Cổng nhân viên. Mất khóa thì cấp lại, không có cách đọc lại.
-- `ip_allow`: dải IP được phép đẩy (cùng cú pháp với dải IP chấm công). Để trống = không giới hạn IP,
-- khi đó khóa là thứ duy nhất chặn kẻ lạ, nên mặc định nên đặt dải.
CREATE TABLE IF NOT EXISTS att_devices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  serial TEXT NOT NULL,
  name TEXT,
  key_hash TEXT NOT NULL,
  key_prefix TEXT,
  ip_allow TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  last_seen_at TEXT, last_ip TEXT, push_count INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS ux_att_device_serial ON att_devices(serial) WHERE deleted_at IS NULL;
