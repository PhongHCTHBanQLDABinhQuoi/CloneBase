-- Dòng 473 — đăng nhập một lần (SSO) qua OpenID Connect.
--
-- Chỉ LIÊN KẾT với tài khoản đã đăng ký sẵn; KHÔNG tự tạo tài khoản. Đây là quyết định bảo mật, không
-- phải thiếu sót: cơ quan cấp trên mở định danh cho cả thành phố, nên để tự tạo thì bất kỳ ai có định
-- danh thành phố cũng vào được dữ liệu của Ban.
CREATE TABLE IF NOT EXISTS sso_providers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL,
  name TEXT NOT NULL,
  issuer TEXT NOT NULL DEFAULT '',
  authorize_url TEXT NOT NULL,
  token_url TEXT NOT NULL,
  userinfo_url TEXT NOT NULL DEFAULT '',
  client_id TEXT NOT NULL,
  client_secret TEXT NOT NULL DEFAULT '',
  scopes TEXT NOT NULL DEFAULT 'openid profile email',
  -- Khớp người dùng theo trường nào của định danh: 'email' hoặc 'username'.
  khop_theo TEXT NOT NULL DEFAULT 'email',
  -- Danh sách tên miền thư được chấp nhận (trống = không giới hạn thêm).
  mien_cho_phep TEXT NOT NULL DEFAULT '',
  is_active INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  updated_at TEXT,
  deleted_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_sso_providers_slug ON sso_providers(slug) WHERE deleted_at IS NULL;

-- Một định danh bên ngoài ứng với đúng một tài khoản trong hệ thống, và ngược lại.
CREATE TABLE IF NOT EXISTS sso_links (
  provider_id INTEGER NOT NULL,
  subject TEXT NOT NULL,
  user_id INTEGER NOT NULL,
  email TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  last_login_at TEXT,
  PRIMARY KEY (provider_id, subject)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_sso_links_user ON sso_links(provider_id, user_id);

-- Bước chờ giữa lúc chuyển sang nhà cung cấp và lúc quay về (chống CSRF + chống đổi mã).
CREATE TABLE IF NOT EXISTS sso_states (
  id TEXT PRIMARY KEY,
  provider_id INTEGER NOT NULL,
  verifier TEXT NOT NULL,
  nonce TEXT NOT NULL DEFAULT '',
  next_url TEXT NOT NULL DEFAULT '',
  ip TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  expires_at TEXT NOT NULL
);
