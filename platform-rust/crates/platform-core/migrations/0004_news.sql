-- 0004_news.sql — module BẢNG TIN (news), PHẦN LÕI. Module đầu tiên được port sang Rust.
-- Port lõi từ server/modules/news (index.js migration 001_init): chuyên mục + bài viết + đối
-- tượng nhận theo phòng + đã đọc/xác nhận + thích. CHƯA port (đợt sau): kênh riêng, bình chọn,
-- sự kiện, hỏi–đáp nâng cao, kho tri thức, thư viện, duyệt bài, thùng rác (inside.js/extra.js).
--
-- Bài viết là một THỰC THỂ per-object: đăng ký 'news_post' vào sổ thực thể (entity registry) để
-- quyết canView/canComment/canAttach cho file + bình luận đính kèm.

CREATE TABLE news_categories (
    id          BIGSERIAL PRIMARY KEY,
    name        TEXT        NOT NULL,
    description TEXT,
    color       TEXT,
    sort_order  INTEGER     NOT NULL DEFAULT 0,
    created_by  BIGINT,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    deleted_at  TIMESTAMPTZ
);

CREATE TABLE news_posts (
    id             BIGSERIAL PRIMARY KEY,
    type           TEXT        NOT NULL DEFAULT 'post',       -- announcement|post|question|idea
    category_id    BIGINT      REFERENCES news_categories(id),
    title          TEXT        NOT NULL,
    body           TEXT,
    audience       TEXT        NOT NULL DEFAULT 'all',        -- all | depts (ở news_post_depts)
    pinned         BOOLEAN     NOT NULL DEFAULT FALSE,
    important      BOOLEAN     NOT NULL DEFAULT FALSE,        -- yêu cầu xác nhận đã đọc
    allow_comments BOOLEAN     NOT NULL DEFAULT TRUE,
    status         TEXT        NOT NULL DEFAULT 'published',  -- draft | published | hidden
    publish_at     TIMESTAMPTZ,                               -- thời điểm hiển thị (hẹn giờ)
    notified_at    TIMESTAMPTZ,                               -- đã gửi thông báo phát hành
    author_id      BIGINT      NOT NULL,
    view_count     BIGINT      NOT NULL DEFAULT 0,
    created_by     BIGINT,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_by     BIGINT,
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    deleted_at     TIMESTAMPTZ
);
CREATE INDEX idx_news_posts_pub    ON news_posts(status, publish_at);
CREATE INDEX idx_news_posts_type   ON news_posts(type);
CREATE INDEX idx_news_posts_author ON news_posts(author_id);

CREATE TABLE news_post_depts (
    post_id       BIGINT NOT NULL REFERENCES news_posts(id) ON DELETE CASCADE,
    department_id BIGINT NOT NULL,
    PRIMARY KEY (post_id, department_id)
);

CREATE TABLE news_reads (
    post_id      BIGINT NOT NULL REFERENCES news_posts(id) ON DELETE CASCADE,
    user_id      BIGINT NOT NULL,
    read_at      TIMESTAMPTZ,
    confirmed_at TIMESTAMPTZ,
    PRIMARY KEY (post_id, user_id)
);
CREATE INDEX idx_news_reads_user ON news_reads(user_id);

CREATE TABLE news_likes (
    post_id    BIGINT NOT NULL REFERENCES news_posts(id) ON DELETE CASCADE,
    user_id    BIGINT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (post_id, user_id)
);
