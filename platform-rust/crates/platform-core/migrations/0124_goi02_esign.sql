-- Gói 2 (ký điện tử): bản nháp trình ký riêng của người soạn; khung mã QR / ngày ký đặt trên trang.
CREATE TABLE IF NOT EXISTS esign_drafts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  payload TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_esign_drafts_user ON esign_drafts(user_id, updated_at);
ALTER TABLE esign_docs ADD COLUMN marks TEXT;
