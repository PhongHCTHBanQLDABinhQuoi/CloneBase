-- 0003_groups_entities.sql — hoàn tất NỀN kiểm quyền:
--   (1) Nhóm người dùng (tổ công tác / ban chỉ đạo / hội đồng …) — vai trò gán cho nhóm được
--       thành viên THỪA HƯỞNG (xử lý ở rbac::load_user; KHÔNG bao giờ gồm vai trò admin).
--   (2) Thực thể đính kèm per-object: bảng files + comments (entity registry quyết canView/
--       canEdit ở tầng code; admin KHÔNG vượt quyền thực thể đã đăng ký — VD văn bản mật).
-- Port từ server/core/schema.js (user_groups*, files, comments) + groups.js + services.js.

-- ── Nhóm người dùng ngoài phòng ban ────────────────────────────────────────────────────────
CREATE TABLE user_groups (
    id           BIGSERIAL PRIMARY KEY,
    name         TEXT        NOT NULL,
    code         TEXT,
    kind         TEXT        NOT NULL DEFAULT 'taskforce', -- taskforce|steering|council|committee|other
    description  TEXT,
    decision_ref TEXT,                                     -- căn cứ thành lập (số quyết định)
    start_date   DATE,
    end_date     DATE,
    created_by   BIGINT,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    deleted_at   TIMESTAMPTZ
);

CREATE TABLE user_group_members (
    group_id  BIGINT NOT NULL REFERENCES user_groups(id) ON DELETE CASCADE,
    user_id   BIGINT NOT NULL REFERENCES users(id)       ON DELETE CASCADE,
    role      TEXT   NOT NULL DEFAULT 'member',  -- member | manager (người quản lý nhóm)
    position  TEXT,                              -- vai trò trong nhóm: Tổ trưởng, Thư ký…
    added_by  BIGINT,
    added_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (group_id, user_id)
);
CREATE INDEX idx_group_members_user ON user_group_members(user_id);

CREATE TABLE user_group_roles (
    group_id BIGINT NOT NULL REFERENCES user_groups(id) ON DELETE CASCADE,
    role_id  BIGINT NOT NULL REFERENCES roles(id)       ON DELETE CASCADE,
    PRIMARY KEY (group_id, role_id)
);

-- ── Thực thể đính kèm per-object ────────────────────────────────────────────────────────────
-- files.entity = NULL: tệp mới tải lên, chỉ người tải (và admin) xem được cho tới khi được gắn.
CREATE TABLE files (
    id            BIGSERIAL PRIMARY KEY,
    original_name TEXT        NOT NULL,
    stored_path   TEXT        NOT NULL,
    mime          TEXT,
    size          BIGINT,
    sha256        TEXT,
    uploaded_by   BIGINT,
    entity        TEXT,       -- loại thực thể sở hữu (docs, task, comment, public…) hoặc NULL
    entity_id     BIGINT,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    deleted_at    TIMESTAMPTZ,
    deleted_by    BIGINT
);
CREATE INDEX idx_files_entity ON files(entity, entity_id);

CREATE TABLE comments (
    id         BIGSERIAL PRIMARY KEY,
    entity     TEXT        NOT NULL,
    entity_id  BIGINT      NOT NULL,
    user_id    BIGINT      NOT NULL,
    body       TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    deleted_at TIMESTAMPTZ
);
CREATE INDEX idx_comments_entity ON comments(entity, entity_id);
