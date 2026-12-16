-- 0033_holidays — bảo đảm bảng `holidays` có đủ cột `part` + `kind`.
--
-- Bối cảnh: strangler-fig dùng chung data/app.db với Node. Node tạo `holidays` (date, name) rồi
-- `ALTER ADD COLUMN part/kind` (có try/catch). Phía Rust TRƯỚC ĐÂY không hề tạo bảng này, nên:
--   * DB chung với Node: có đủ part/kind — các query `SELECT … part … FROM holidays`
--     (meetings/series, citizen, attendance, admin) chạy đúng.
--   * DB Rust-thuần / DB Node cũ chưa chạy ALTER: THIẾU bảng hoặc thiếu cột `part` ⇒ runtime lỗi
--     "no such column: part" làm gãy lịch họp lặp, lịch tiếp công dân, bảng công.
--
-- Migration này vá cả hai: tạo bảng nếu chưa có (khớp schema Node) rồi thêm part/kind. Trên DB đã
-- có sẵn cột, runner (migrate.rs) bỏ qua "duplicate column name" — an toàn khi dùng chung với Node.

CREATE TABLE IF NOT EXISTS holidays (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  date TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL
);

ALTER TABLE holidays ADD COLUMN part TEXT NOT NULL DEFAULT 'full';    -- full | morning | afternoon
ALTER TABLE holidays ADD COLUMN kind TEXT NOT NULL DEFAULT 'holiday'; -- holiday | makeup
