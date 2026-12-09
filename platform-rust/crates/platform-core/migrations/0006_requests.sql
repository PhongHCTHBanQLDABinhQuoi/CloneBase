-- ╔══════════════════════════════════════════════════════════════════════════╗
-- ║ 0006 — Module ĐỀ XUẤT – PHÊ DUYỆT (Base Request, bản port lõi sang Rust)    ║
-- ╚══════════════════════════════════════════════════════════════════════════╝
-- Loại đề xuất cấu hình được (biểu mẫu trường động + luồng duyệt nhiều bước:
-- tuần tự / song song / một-người-bất-kỳ; người duyệt: quản lý trực tiếp, trưởng phòng,
-- lãnh đạo Ban, giám đốc, người/vai trò cụ thể, hoặc người đề xuất tự chọn).
-- Lập nháp → gửi → duyệt / từ chối / trả lại bổ sung → gửi lại; người theo dõi; lịch sử.
-- (Các phần nặng của Base tạm hoãn: SLA giờ, ủy quyền, điều kiện bước, bộ đếm số phiếu,
--  nhãn, mẫu in Word, liên kết — sẽ bổ sung ở đợt sau.)
--
-- JSON (fields/steps/data/approver_choices) lưu dạng TEXT để không phụ thuộc feature JSONB
-- của sqlx; tầng service tự parse. Thời điểm đọc dạng TEXT (to_char) như các module khác.

-- ── Loại đề xuất (biểu mẫu + luồng duyệt) ───────────────────────────────────
CREATE TABLE req_types (
    id             BIGSERIAL PRIMARY KEY,
    name           TEXT        NOT NULL,
    group_name     TEXT,
    description    TEXT,
    fields         TEXT        NOT NULL DEFAULT '[]',   -- [{key,label,type,required,options}]
    steps          TEXT        NOT NULL DEFAULT '[]',   -- [{key,name,approver_type,mode,user_id,user_ids,role,candidates}]
    is_active      BOOLEAN     NOT NULL DEFAULT TRUE,
    sort_order     INTEGER     NOT NULL DEFAULT 0,
    created_by     BIGINT,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    deleted_at     TIMESTAMPTZ
);
CREATE INDEX idx_req_types_active ON req_types(is_active, sort_order);

-- ── Đề xuất ─────────────────────────────────────────────────────────────────
CREATE TABLE req_requests (
    id               BIGSERIAL PRIMARY KEY,
    code             TEXT,                               -- ĐX-YYYY-NNNN (cấp khi gửi lần đầu)
    code_year        INTEGER,
    code_seq         INTEGER,
    type_id          BIGINT      NOT NULL REFERENCES req_types(id),
    type_name        TEXT,                               -- chụp lại lúc gửi
    fields           TEXT        NOT NULL DEFAULT '[]',  -- chụp biểu mẫu lúc gửi
    title            TEXT        NOT NULL,
    data             TEXT        NOT NULL DEFAULT '{}',  -- giá trị các trường {key:value}
    approver_choices TEXT        NOT NULL DEFAULT '{}',  -- {stepKey:[user_id]} cho bước tự chọn
    urgent           BOOLEAN     NOT NULL DEFAULT FALSE,
    requester_id     BIGINT      NOT NULL,
    department_id    BIGINT,
    status           TEXT        NOT NULL DEFAULT 'draft',  -- draft|pending|approved|rejected|returned|cancelled
    round            INTEGER     NOT NULL DEFAULT 0,
    current_step_id  BIGINT,
    submitted_at     TIMESTAMPTZ,
    decided_at       TIMESTAMPTZ,
    decided_note     TEXT,
    created_by       BIGINT,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    deleted_at       TIMESTAMPTZ
);
CREATE UNIQUE INDEX idx_req_code ON req_requests(code) WHERE code IS NOT NULL;
CREATE INDEX idx_req_requester ON req_requests(requester_id, status);
CREATE INDEX idx_req_type ON req_requests(type_id);
CREATE INDEX idx_req_dept ON req_requests(department_id);
CREATE INDEX idx_req_curstep ON req_requests(current_step_id);

-- ── Bước duyệt (vật chất hóa khi gửi, theo vòng duyệt) ───────────────────────
CREATE TABLE req_steps (
    id            BIGSERIAL PRIMARY KEY,
    request_id    BIGINT      NOT NULL REFERENCES req_requests(id) ON DELETE CASCADE,
    round         INTEGER     NOT NULL,
    step_no       INTEGER     NOT NULL,
    name          TEXT        NOT NULL,
    approver_type TEXT,
    step_key      TEXT,
    mode          TEXT        NOT NULL DEFAULT 'sequential',  -- sequential|parallel|any
    status        TEXT        NOT NULL DEFAULT 'waiting',     -- waiting|pending|approved|rejected|returned|skipped|cancelled
    skip_reason   TEXT,
    activated_at  TIMESTAMPTZ,
    decided_at    TIMESTAMPTZ
);
CREATE INDEX idx_req_steps_req ON req_steps(request_id, round);

-- ── Người duyệt của từng bước ───────────────────────────────────────────────
CREATE TABLE req_approvers (
    id         BIGSERIAL PRIMARY KEY,
    step_id    BIGINT      NOT NULL REFERENCES req_steps(id) ON DELETE CASCADE,
    request_id BIGINT      NOT NULL,
    user_id    BIGINT      NOT NULL,
    grp        INTEGER     NOT NULL DEFAULT 1,
    kind       TEXT        NOT NULL DEFAULT 'auto',
    status     TEXT        NOT NULL DEFAULT 'pending',   -- pending|queued|approved|rejected|returned|skipped
    note       TEXT,
    acted_at   TIMESTAMPTZ,
    acted_by   BIGINT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_req_appr_user ON req_approvers(user_id, status);
CREATE INDEX idx_req_appr_step ON req_approvers(step_id);
CREATE INDEX idx_req_appr_req ON req_approvers(request_id);

-- ── Người theo dõi ──────────────────────────────────────────────────────────
CREATE TABLE req_followers (
    request_id BIGINT NOT NULL REFERENCES req_requests(id) ON DELETE CASCADE,
    user_id    BIGINT NOT NULL,
    PRIMARY KEY (request_id, user_id)
);
CREATE INDEX idx_req_fol_user ON req_followers(user_id);

-- ── Lịch sử xử lý ───────────────────────────────────────────────────────────
CREATE TABLE req_history (
    id         BIGSERIAL PRIMARY KEY,
    request_id BIGINT      NOT NULL REFERENCES req_requests(id) ON DELETE CASCADE,
    user_id    BIGINT,
    action     TEXT,
    text       TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_req_hist ON req_history(request_id);
