-- Gói 2 — Ủy quyền: thu hẹp phạm vi theo loại việc, và nhật ký "đã xử lý thay mặt".
ALTER TABLE dl_delegations ADD COLUMN limits TEXT;

-- Dấu vết kiểm toán: chỉ ghi thêm. Trigger chép từ nhật ký của từng phân hệ nên mọi đường ghi (Rust lẫn Node)
-- đều vào đây, và vẫn còn khi phiếu gốc bị xóa. Cố ý KHÔNG chép nội dung ý kiến.
CREATE TABLE IF NOT EXISTS dl_action_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  delegation_id INTEGER, principal_id INTEGER NOT NULL, actor_id INTEGER NOT NULL,
  module TEXT NOT NULL, object_id INTEGER NOT NULL, action TEXT, created_at TEXT);
CREATE INDEX IF NOT EXISTS idx_dl_action_log ON dl_action_log(delegation_id, id);

CREATE TRIGGER IF NOT EXISTS trg_dl_log_req AFTER INSERT ON req_history WHEN NEW.on_behalf_of IS NOT NULL AND NEW.user_id IS NOT NULL
BEGIN
  INSERT INTO dl_action_log (delegation_id, principal_id, actor_id, module, object_id, action, created_at)
  VALUES ((SELECT id FROM dl_delegations d WHERE d.principal_id = NEW.on_behalf_of AND d.delegate_id = NEW.user_id AND d.deleted_at IS NULL
      AND d.scopes LIKE '%"requests"%' AND d.start_at <= NEW.created_at AND d.end_at >= NEW.created_at ORDER BY d.status = 'active' DESC, d.id DESC LIMIT 1),
    NEW.on_behalf_of, NEW.user_id, 'requests', NEW.request_id, NEW.action, NEW.created_at);
END;
CREATE TRIGGER IF NOT EXISTS trg_dl_log_wf AFTER INSERT ON wf_history WHEN NEW.on_behalf_of IS NOT NULL AND NEW.user_id IS NOT NULL
BEGIN
  INSERT INTO dl_action_log (delegation_id, principal_id, actor_id, module, object_id, action, created_at)
  VALUES ((SELECT id FROM dl_delegations d WHERE d.principal_id = NEW.on_behalf_of AND d.delegate_id = NEW.user_id AND d.deleted_at IS NULL
      AND d.scopes LIKE '%"workflow"%' AND d.start_at <= NEW.created_at AND d.end_at >= NEW.created_at ORDER BY d.status = 'active' DESC, d.id DESC LIMIT 1),
    NEW.on_behalf_of, NEW.user_id, 'workflow', NEW.job_id, NEW.action, NEW.created_at);
END;
CREATE TRIGGER IF NOT EXISTS trg_dl_log_to AFTER INSERT ON to_history WHEN NEW.on_behalf_of IS NOT NULL AND NEW.user_id IS NOT NULL
BEGIN
  INSERT INTO dl_action_log (delegation_id, principal_id, actor_id, module, object_id, action, created_at)
  VALUES ((SELECT id FROM dl_delegations d WHERE d.principal_id = NEW.on_behalf_of AND d.delegate_id = NEW.user_id AND d.deleted_at IS NULL
      AND d.scopes LIKE '%"timeoff"%' AND d.start_at <= NEW.created_at AND d.end_at >= NEW.created_at ORDER BY d.status = 'active' DESC, d.id DESC LIMIT 1),
    NEW.on_behalf_of, NEW.user_id, 'timeoff', NEW.request_id, NEW.action, NEW.created_at);
END;

-- Chép lại những việc đã làm thay trước khi có bảng này.
INSERT INTO dl_action_log (delegation_id, principal_id, actor_id, module, object_id, action, created_at)
SELECT (SELECT id FROM dl_delegations d WHERE d.principal_id = h.ob AND d.delegate_id = h.user_id AND d.deleted_at IS NULL
      AND d.scopes LIKE '%"' || h.module || '"%' AND d.start_at <= h.created_at AND d.end_at >= h.created_at ORDER BY d.id DESC LIMIT 1),
  h.ob, h.user_id, h.module, h.object_id, h.action, h.created_at
FROM (
  SELECT on_behalf_of AS ob, user_id, 'requests' AS module, request_id AS object_id, action, created_at FROM req_history WHERE on_behalf_of IS NOT NULL AND user_id IS NOT NULL
  UNION ALL SELECT on_behalf_of, user_id, 'workflow', job_id, action, created_at FROM wf_history WHERE on_behalf_of IS NOT NULL AND user_id IS NOT NULL
  UNION ALL SELECT on_behalf_of, user_id, 'timeoff', request_id, action, created_at FROM to_history WHERE on_behalf_of IS NOT NULL AND user_id IS NOT NULL
) h ORDER BY h.created_at;

CREATE TRIGGER IF NOT EXISTS trg_dl_log_no_update BEFORE UPDATE ON dl_action_log
BEGIN
  SELECT RAISE(ABORT, 'nhật ký ủy quyền chỉ được ghi thêm');
END;
CREATE TRIGGER IF NOT EXISTS trg_dl_log_no_delete BEFORE DELETE ON dl_action_log
BEGIN
  SELECT RAISE(ABORT, 'nhật ký ủy quyền chỉ được ghi thêm');
END;
