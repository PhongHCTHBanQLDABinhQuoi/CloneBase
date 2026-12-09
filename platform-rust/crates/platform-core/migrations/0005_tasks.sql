-- 0005_tasks.sql — module CÔNG VIỆC (tương đương Base Wework), PHẦN LÕI.
-- Port từ server/modules/tasks (Node/SQLite) sang PostgreSQL. Đã port: dự án/nhóm việc,
-- giao việc (chủ trì + phối hợp + theo dõi), việc con, checklist, tiến độ, báo cáo kết quả →
-- duyệt/trả lại (đánh giá chất lượng), đề nghị gia hạn, lịch sử.
-- CHƯA port (đợt sau — cần hạ tầng notify/scheduler/audit/upload + ext): nhãn, trường tùy chỉnh,
-- phụ thuộc, mốc (milestone)/Gantt, việc lặp lại, nhân bản nâng cao, bàn giao, xuất Excel.

CREATE TABLE IF NOT EXISTS task_projects (
  id            BIGSERIAL PRIMARY KEY,
  name          TEXT NOT NULL,
  code          TEXT,
  description   TEXT,
  department_id BIGINT,
  owner_id      BIGINT,
  visibility    TEXT NOT NULL DEFAULT 'members',   -- members | department | public
  status        TEXT NOT NULL DEFAULT 'active',     -- active | closed
  color         TEXT,
  start_date    DATE,
  end_date      DATE,
  created_by    BIGINT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at    TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS task_project_members (
  project_id BIGINT NOT NULL REFERENCES task_projects(id) ON DELETE CASCADE,
  user_id    BIGINT NOT NULL,
  role       TEXT NOT NULL DEFAULT 'member',        -- member | manager
  PRIMARY KEY (project_id, user_id)
);

CREATE TABLE IF NOT EXISTS task_sections (
  id         BIGSERIAL PRIMARY KEY,
  project_id BIGINT NOT NULL REFERENCES task_projects(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  sort_order INT DEFAULT 0
);

CREATE TABLE IF NOT EXISTS tasks (
  id               BIGSERIAL PRIMARY KEY,
  project_id       BIGINT,
  section_id       BIGINT,
  parent_id        BIGINT,
  title            TEXT NOT NULL,
  description      TEXT,
  expected_output  TEXT,
  assigner_id      BIGINT,          -- người giao việc
  assignee_id      BIGINT,          -- người chủ trì thực hiện
  department_id    BIGINT,          -- phòng của người chủ trì (để data-scope)
  priority         TEXT NOT NULL DEFAULT 'normal',  -- low | normal | high | urgent
  status           TEXT NOT NULL DEFAULT 'todo',    -- todo | doing | review | done | cancelled
  progress         INT  NOT NULL DEFAULT 0,
  start_date       DATE,
  due_date         TIMESTAMPTZ,
  original_due_date TIMESTAMPTZ,
  submitted_at     TIMESTAMPTZ,
  completed_at     TIMESTAMPTZ,
  result           TEXT,
  quality          TEXT,            -- dat | khong_dat
  quality_note     TEXT,
  approved_by      BIGINT,
  approved_at      TIMESTAMPTZ,
  require_approval BOOLEAN NOT NULL DEFAULT TRUE,
  source_type      TEXT,
  source_id        BIGINT,
  sort_order       INT DEFAULT 0,
  is_urgent        BOOLEAN NOT NULL DEFAULT FALSE,
  is_important     BOOLEAN NOT NULL DEFAULT FALSE,
  estimated_hours  DOUBLE PRECISION,
  reminded_at      TIMESTAMPTZ,
  overdue_notified_at TIMESTAMPTZ,
  created_by       BIGINT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at       TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_tasks_assignee ON tasks(assignee_id, status);
CREATE INDEX IF NOT EXISTS idx_tasks_assigner ON tasks(assigner_id);
CREATE INDEX IF NOT EXISTS idx_tasks_project  ON tasks(project_id);
CREATE INDEX IF NOT EXISTS idx_tasks_parent   ON tasks(parent_id);
CREATE INDEX IF NOT EXISTS idx_tasks_due      ON tasks(due_date);
CREATE INDEX IF NOT EXISTS idx_tasks_source   ON tasks(source_type, source_id);

CREATE TABLE IF NOT EXISTS task_participants (
  task_id BIGINT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  user_id BIGINT NOT NULL,
  role    TEXT NOT NULL,                              -- collaborator | follower
  PRIMARY KEY (task_id, user_id, role)
);
CREATE INDEX IF NOT EXISTS idx_task_part_user ON task_participants(user_id);

CREATE TABLE IF NOT EXISTS task_checklist (
  id         BIGSERIAL PRIMARY KEY,
  task_id    BIGINT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  content    TEXT NOT NULL,
  done       BOOLEAN NOT NULL DEFAULT FALSE,
  done_by    BIGINT,
  done_at    TIMESTAMPTZ,
  sort_order INT DEFAULT 0
);

CREATE TABLE IF NOT EXISTS task_history (
  id         BIGSERIAL PRIMARY KEY,
  task_id    BIGINT NOT NULL,
  user_id    BIGINT,
  action     TEXT,
  text       TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_task_hist ON task_history(task_id);

CREATE TABLE IF NOT EXISTS task_extensions (
  id           BIGSERIAL PRIMARY KEY,
  task_id      BIGINT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  requested_by BIGINT,
  old_due      TIMESTAMPTZ,
  new_due      TIMESTAMPTZ,
  reason       TEXT,
  status       TEXT NOT NULL DEFAULT 'pending',       -- pending | approved | rejected
  decided_by   BIGINT,
  decided_at   TIMESTAMPTZ,
  note         TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
