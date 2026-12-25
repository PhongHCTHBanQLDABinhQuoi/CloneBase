-- Trường tùy biến cho tài sản (khớp migration 003_custom_fields của server/modules/assets/schema.js).
CREATE TABLE IF NOT EXISTS ast_custom_fields (
  id INTEGER PRIMARY KEY AUTOINCREMENT, label TEXT NOT NULL, type TEXT NOT NULL DEFAULT 'text', options TEXT,
  required INTEGER NOT NULL DEFAULT 0, sort_order INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE TABLE IF NOT EXISTS ast_custom_values (
  asset_id INTEGER NOT NULL, field_id INTEGER NOT NULL, value TEXT NOT NULL, updated_at TEXT,
  PRIMARY KEY (asset_id, field_id));
