-- 0011_booking — schema phân hệ Đặt xe/thiết bị (tiền tố bk_).
-- Port nguyên văn 2 migration Node: 001_init (server/modules/booking/index.js)
-- + 002_rules_groups_fuel (server/modules/booking/ext.js MIGRATION_SQL). Dialect SQLite.
-- ALTER bk_bookings áp sau CREATE trong cùng file. Cột manager_id là của bk_resources (bảng tạo mới) — không trùng cột lõi.
-- KHÔNG sửa migration đã áp (sqlx checksum) — chỉ thêm số mới.

-- ===== 001_init =====
CREATE TABLE IF NOT EXISTS bk_resources (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,
  name TEXT NOT NULL, code TEXT,
  plate_no TEXT, seats INTEGER, driver_id INTEGER, driver_name TEXT, odometer INTEGER,
  category TEXT, location TEXT, description TEXT, asset_code TEXT,
  manager_id INTEGER,
  require_approval INTEGER NOT NULL DEFAULT 1,
  active INTEGER NOT NULL DEFAULT 1, sort_order INTEGER DEFAULT 0,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_bk_res_kind ON bk_resources(kind, active);

CREATE TABLE IF NOT EXISTS bk_bookings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  resource_kind TEXT NOT NULL, resource_id INTEGER NOT NULL,
  title TEXT NOT NULL, start_at TEXT NOT NULL, end_at TEXT NOT NULL,
  destination TEXT, pickup TEXT, passengers INTEGER, participants_text TEXT, note TEXT,
  requester_id INTEGER NOT NULL, department_id INTEGER,
  status TEXT NOT NULL DEFAULT 'pending',
  decided_by INTEGER, decided_at TEXT, decision_note TEXT,
  cancelled_by INTEGER, cancelled_at TEXT, cancel_reason TEXT,
  km_start INTEGER, km_end INTEGER, returned_at TEXT, returned_by INTEGER, return_note TEXT,
  reminded_at TEXT, return_reminded_at TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_bk_book_res ON bk_bookings(resource_kind, resource_id, start_at, end_at);
CREATE INDEX IF NOT EXISTS idx_bk_book_req ON bk_bookings(requester_id, status);
CREATE INDEX IF NOT EXISTS idx_bk_book_time ON bk_bookings(start_at);

CREATE TABLE IF NOT EXISTS bk_participants (
  booking_id INTEGER NOT NULL REFERENCES bk_bookings(id) ON DELETE CASCADE, user_id INTEGER NOT NULL,
  PRIMARY KEY (booking_id, user_id));
CREATE INDEX IF NOT EXISTS idx_bk_part_user ON bk_participants(user_id);

CREATE TABLE IF NOT EXISTS bk_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT, booking_id INTEGER NOT NULL, user_id INTEGER, action TEXT, text TEXT, created_at TEXT);
CREATE INDEX IF NOT EXISTS idx_bk_hist ON bk_history(booking_id);

-- ===== 002_rules_groups_fuel: quy định theo tài nguyên, đặt lặp/nhóm, nhận-trả, nhiên liệu =====
CREATE TABLE IF NOT EXISTS bk_resource_rules (
  kind TEXT NOT NULL, resource_id INTEGER NOT NULL, max_per_month INTEGER, max_hours REAL, buffer_min INTEGER,
  updated_by INTEGER, updated_at TEXT, PRIMARY KEY (kind, resource_id));
ALTER TABLE bk_bookings ADD COLUMN group_id TEXT;
ALTER TABLE bk_bookings ADD COLUMN repeat_text TEXT;
ALTER TABLE bk_bookings ADD COLUMN picked_up_at TEXT;
ALTER TABLE bk_bookings ADD COLUMN picked_up_by INTEGER;
ALTER TABLE bk_bookings ADD COLUMN pickup_note TEXT;
ALTER TABLE bk_bookings ADD COLUMN fuel_start_pct INTEGER;
ALTER TABLE bk_bookings ADD COLUMN fuel_end_pct INTEGER;
ALTER TABLE bk_bookings ADD COLUMN fuel_liters REAL;
ALTER TABLE bk_bookings ADD COLUMN fuel_cost INTEGER;
CREATE INDEX IF NOT EXISTS idx_bk_book_group ON bk_bookings(group_id);
