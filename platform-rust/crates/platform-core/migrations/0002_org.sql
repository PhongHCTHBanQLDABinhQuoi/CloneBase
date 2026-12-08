-- 0002_org.sql — tổ chức: phòng ban, chức danh, và các cột tổ chức của users.
-- Nền cho per-object authz (data-scope theo phòng ban): "người quản lý thấy dữ liệu phòng
-- mình + phòng con". Port từ server/core/schema.js (departments/positions + cột trên users).
--
-- head/deputy/leader_user_id và manager_id tham chiếu users nhưng KHÔNG đặt FK (giống Node:
-- khai báo INTEGER trần) — tránh phụ thuộc vòng users↔departments và cho phép nhập dữ liệu
-- theo thứ tự bất kỳ khi di cư.

CREATE TABLE departments (
    id             BIGSERIAL PRIMARY KEY,
    name           TEXT        NOT NULL,
    code           TEXT,
    parent_id      BIGINT      REFERENCES departments(id),
    kind           TEXT        NOT NULL DEFAULT 'department',  -- board | department | team
    head_user_id   BIGINT,    -- trưởng phòng
    deputy_user_id BIGINT,    -- phó phòng
    leader_user_id BIGINT,    -- lãnh đạo Ban phụ trách
    description    TEXT,
    sort_order     INTEGER     NOT NULL DEFAULT 0,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    deleted_at     TIMESTAMPTZ
);
CREATE INDEX idx_departments_parent ON departments(parent_id);

CREATE TABLE positions (
    id          BIGSERIAL PRIMARY KEY,
    name        TEXT        NOT NULL,
    code        TEXT,
    level       INTEGER     NOT NULL DEFAULT 5,
    job_group   TEXT        NOT NULL DEFAULT 'professional',  -- leader | professional | support
    description TEXT,
    sort_order  INTEGER     NOT NULL DEFAULT 0,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    deleted_at  TIMESTAMPTZ
);

-- Cột tổ chức trên users (thêm vào bảng tạo ở 0001).
ALTER TABLE users ADD COLUMN department_id BIGINT REFERENCES departments(id);
ALTER TABLE users ADD COLUMN position_id   BIGINT REFERENCES positions(id);
ALTER TABLE users ADD COLUMN manager_id    BIGINT REFERENCES users(id);  -- quản lý trực tiếp
ALTER TABLE users ADD COLUMN is_manager    BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE users ADD COLUMN deleted_at    TIMESTAMPTZ;  -- soft-delete (giống Node)
CREATE INDEX idx_users_department ON users(department_id);
CREATE INDEX idx_users_manager    ON users(manager_id);
