-- Dòng 594: BỘ CHỈ SỐ, NHÓM CHỈ SỐ và KR theo CÔNG THỨC cho phân hệ Mục tiêu.
--
-- Trước đây một kết quả then chốt chỉ có ba kiểu rời rạc (số lượng / phần trăm / có-không), mỗi KR
-- tự khai tên và đơn vị riêng. Hai mục tiêu cùng đo "tỷ lệ hồ sơ đúng hạn" nhưng gõ tên khác nhau
-- thì không cộng lại, không so sánh được, và không có chỗ nào khai một lần "đơn vị là %, càng cao
-- càng tốt" để mọi mục tiêu dùng chung.
--
-- Bộ chỉ số là danh mục đó: mỗi chỉ số có mã, tên, đơn vị, kiểu và CHIỀU TỐT (lên hay xuống), xếp
-- theo nhóm. KR trỏ vào một chỉ số thì thừa hưởng toàn bộ, nên cùng một chỉ số ở mười mục tiêu vẫn
-- là một thứ.
--
-- Công thức: KR kiểu `formula` tính giá trị từ các KR khác CÙNG MỤC TIÊU theo mã của chúng, ví dụ
-- "ho_so_dung_han / ho_so_tiep_nhan * 100". Phần phân tích và kiểm vòng tròn dùng chung
-- `formula_kit` với Đề xuất / Bảng dữ liệu, không nhân bản phép tính.

CREATE TABLE IF NOT EXISTS gl_metric_groups (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);

CREATE TABLE IF NOT EXISTS gl_metrics (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  group_id INTEGER,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  unit TEXT,
  -- number | percent | money | boolean
  kind TEXT NOT NULL DEFAULT 'number',
  -- up = càng cao càng tốt, down = càng thấp càng tốt
  direction TEXT NOT NULL DEFAULT 'up',
  description TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);

-- Mã chỉ số là duy nhất trong những chỉ số còn sống (xóa mềm rồi thì dùng lại mã được).
CREATE UNIQUE INDEX IF NOT EXISTS idx_gl_metrics_code ON gl_metrics(code) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_gl_metrics_group ON gl_metrics(group_id);

ALTER TABLE gl_key_results ADD COLUMN metric_id INTEGER;
-- Mã để công thức của KR khác gọi tới, duy nhất trong phạm vi MỘT mục tiêu.
ALTER TABLE gl_key_results ADD COLUMN code TEXT;
ALTER TABLE gl_key_results ADD COLUMN formula TEXT;
CREATE INDEX IF NOT EXISTS idx_gl_krs_metric ON gl_key_results(metric_id);
