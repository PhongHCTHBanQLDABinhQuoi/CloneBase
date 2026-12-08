-- 0001_core.sql — schema LÕI của bql-platform (PostgreSQL).
--
-- Port từ `server/core/schema.js` của bản Node (CloneBase), PG-hoá:
--   * khoá i64 (BIGSERIAL) thay cho INTEGER của SQLite
--   * TIMESTAMPTZ + now() thay cho TEXT/strftime
--   * ràng buộc FK ON DELETE CASCADE thật (SQLite cũ bật/tắt pragma)
--
-- Phân quyền: users --user_roles--> roles --role_permissions--> permissions.
-- admin = role.code 'admin' nắm permission.code '*' (wildcard). Xem seed.rs.

-- ── Vai trò hệ thống (admin/director/manager/hr/clerk/staff) ────────────────
CREATE TABLE roles (
    id         BIGSERIAL PRIMARY KEY,
    code       TEXT        NOT NULL UNIQUE,         -- admin, director, manager, hr, clerk, staff
    name       TEXT        NOT NULL,
    is_system  BOOLEAN     NOT NULL DEFAULT FALSE,  -- role hệ thống: không cho xoá ở tầng app
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ── Quyền (permission string) ───────────────────────────────────────────────
CREATE TABLE permissions (
    id          BIGSERIAL PRIMARY KEY,
    code        TEXT NOT NULL UNIQUE,  -- "tasks.view_all", "docs.delete", hoặc "*" (toàn quyền)
    description TEXT
);

-- ── Gán quyền cho vai trò (N–N) ─────────────────────────────────────────────
CREATE TABLE role_permissions (
    role_id       BIGINT NOT NULL REFERENCES roles(id)       ON DELETE CASCADE,
    permission_id BIGINT NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
    PRIMARY KEY (role_id, permission_id)
);

-- ── Người dùng ──────────────────────────────────────────────────────────────
CREATE TABLE users (
    id                   BIGSERIAL PRIMARY KEY,
    username             TEXT        NOT NULL UNIQUE,
    full_name            TEXT        NOT NULL DEFAULT '',
    email                TEXT,
    -- PHC string Argon2id cho user mới; khi migrate từ Node có thể là "scrypt$N$r$p$salt$hash"
    -- (platform-migrate sẽ đọc được hash cũ, rehash sang Argon2id khi user đăng nhập lần đầu).
    password_hash        TEXT        NOT NULL,
    is_active            BOOLEAN     NOT NULL DEFAULT TRUE,
    must_change_password BOOLEAN     NOT NULL DEFAULT FALSE,
    failed_logins        INTEGER     NOT NULL DEFAULT 0,       -- khoá mềm sau N lần sai
    locked_until         TIMESTAMPTZ,
    created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ── Gán vai trò cho người dùng (N–N) ────────────────────────────────────────
CREATE TABLE user_roles (
    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role_id BIGINT NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
    PRIMARY KEY (user_id, role_id)
);

-- ── Phiên đăng nhập ─────────────────────────────────────────────────────────
-- Cookie `qtdh_sid` (httpOnly, SameSite=Lax) chứa TOKEN THẬT (32 byte → hex).
-- CSDL chỉ lưu SHA-256(token) — rò rỉ bảng sessions không suy ra được cookie.
CREATE TABLE sessions (
    id           BIGSERIAL PRIMARY KEY,
    token_hash   TEXT        NOT NULL UNIQUE,         -- hex SHA-256 của token
    user_id      BIGINT      NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at   TIMESTAMPTZ NOT NULL,
    last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_sessions_user    ON sessions(user_id);
CREATE INDEX idx_sessions_expires ON sessions(expires_at);
