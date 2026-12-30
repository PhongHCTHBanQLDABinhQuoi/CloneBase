-- Vai tro phan cap: vai tro cha + pham vi quan ly. Mac dinh trong = khong doi hanh vi.
-- Node khong biet hai thu nay.
ALTER TABLE roles ADD COLUMN parent_role_id INTEGER;

CREATE TABLE IF NOT EXISTS role_manage_scopes (
  role_id   INTEGER NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  kind      TEXT    NOT NULL CHECK (kind IN ('own_department', 'department', 'user')),
  target_id INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (role_id, kind, target_id)
);
