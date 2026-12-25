-- 0102_goi1_dashboard — Gói 1: lịch nhận bản tóm tắt bảng điều hành (thông báo trong hệ thống).
CREATE TABLE IF NOT EXISTS rs_dash_digests (
  user_id      INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  enabled      INTEGER NOT NULL DEFAULT 0,
  weekday      INTEGER NOT NULL DEFAULT 1,   -- 1 = thứ Hai … 7 = Chủ nhật
  hour         INTEGER NOT NULL DEFAULT 7,   -- giờ địa phương (GMT+7)
  last_sent_on TEXT,
  updated_at   TEXT
);
