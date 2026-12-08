'use strict';
/**
 * Module LIÊN KẾT TỰ ĐỘNG (quyền automation.manage): luật "Khi <sự kiện> và <điều kiện> thì <hành động>".
 *  - Sự kiện: tên chuẩn của hợp đồng liên module (task.created, request.approved, workflow.failed, tables.record.created…).
 *  - Điều kiện: so sánh trường của payload hoặc của đối tượng đọc lại qua dịch vụ module nguồn (bằng, khác, chứa, lớn hơn,
 *    nhỏ hơn…), nhóm VÀ/HOẶC.
 *  - Hành động: tạo công việc, gửi thông báo (người/phòng/vai trò/biến), chuyển bước hoặc đánh dấu thất bại phiếu quy trình,
 *    tạo bản ghi bảng dữ liệu, gửi tin vào kênh Tin nhắn, gọi webhook ngoài (ký HMAC-SHA256). Biến mẫu {{id}}, {{title}}…
 *  - Chống vòng lặp (độ sâu tối đa 3, luật không tự kích hoạt lại), chạy dưới danh nghĩa người lưu luật (không vượt quyền),
 *    nhật ký thực thi, chạy lại khi lỗi, báo quản trị khi lỗi, bật/tắt, nhân bản, mẫu luật dựng sẵn.
 */
const { makeEngine, PERM } = require('./engine');
const { buildRoutes } = require('./routes');
const { now } = require('../../core/http');

let E = null;

module.exports = {
  id: 'automation',
  name: 'Liên kết tự động',
  icon: 'git-merge',
  order: 990,
  nav: [{ path: '/automation', label: 'Liên kết tự động', icon: 'git-merge', order: 990, perm: PERM, group: 'admin' }],
  permissions: [
    { code: PERM, name: 'Quản lý liên kết tự động (luật sự kiện, webhook): luật chạy dưới danh nghĩa người lưu luật' },
  ],
  roleDefaults: { director: [], manager: [], hr: [], clerk: [], staff: [] },

  migrations: [{
    id: '001_init',
    sql: `
CREATE TABLE IF NOT EXISTS auto_rules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL, description TEXT, event TEXT NOT NULL,
  conditions TEXT NOT NULL DEFAULT '{}',             -- { match, groups:[{ match, items:[{ source, field, op, value }] }] }
  actions TEXT NOT NULL DEFAULT '[]',                -- [{ id, type, config }]
  enabled INTEGER NOT NULL DEFAULT 1,
  run_as INTEGER,                                    -- người lưu luật gần nhất: hành động chạy với quyền của người này
  template_key TEXT,
  run_count INTEGER NOT NULL DEFAULT 0, success_count INTEGER NOT NULL DEFAULT 0, fail_count INTEGER NOT NULL DEFAULT 0,
  nomatch_count INTEGER NOT NULL DEFAULT 0, denied_count INTEGER NOT NULL DEFAULT 0, loop_skip_count INTEGER NOT NULL DEFAULT 0,
  last_run_at TEXT, last_status TEXT, last_event_at TEXT,
  created_by INTEGER, updated_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_auto_rules_event ON auto_rules(event, enabled);

CREATE TABLE IF NOT EXISTS auto_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  rule_id INTEGER NOT NULL, rule_name TEXT, event TEXT NOT NULL,
  payload TEXT,                                      -- payload đã làm sạch, rút gọn (≤ 8 KB)
  depth INTEGER NOT NULL DEFAULT 0, chain TEXT,      -- độ sâu chuỗi tự động, các luật đã chạy trước trong chuỗi
  status TEXT NOT NULL,                              -- running | success | partial | failed | skipped
  reason TEXT, results TEXT,                         -- [{ index, type, ok, message, ref }]
  run_as INTEGER, trigger TEXT,                      -- event | manual | retry
  retry_of INTEGER, retried_at TEXT, triggered_by INTEGER,
  started_at TEXT, finished_at TEXT, duration_ms INTEGER);
CREATE INDEX IF NOT EXISTS idx_auto_runs_rule ON auto_runs(rule_id, id);
CREATE INDEX IF NOT EXISTS idx_auto_runs_status ON auto_runs(status, id);
CREATE INDEX IF NOT EXISTS idx_auto_runs_time ON auto_runs(started_at);
`,
  }],

  init(ctx) {
    E = makeEngine(ctx);
    E.listenMode = E.attach();
    ctx.automationService = { dispatch: E.dispatch, test: E.test };
    // Lần chạy dở dang do máy chủ dừng giữa chừng: đánh dấu lỗi để có thể chạy lại
    try {
      ctx.db.run(`UPDATE auto_runs SET status = 'failed', reason = 'Máy chủ dừng khi đang chạy luật', finished_at = ? WHERE status = 'running'`, now());
    } catch (e) { console.error('[automation]', e.message); }
    // Dọn nhật ký thực thi cũ (mặc định giữ 180 ngày, cấu hình 'automation.log_days')
    ctx.scheduler.daily('automation.purge_runs', '03:20', () => {
      const days = Math.max(30, Number(ctx.settings.get('automation.log_days', 180)) || 180);
      ctx.db.run('DELETE FROM auto_runs WHERE started_at < ?', now(new Date(Date.now() - days * 86400000)));
    });
  },

  routes(r, ctx) { buildRoutes(r, ctx, E); },

  summary(ctx, user) {
    if (!ctx.rbac.can(user, PERM)) return null;
    const since = now(new Date(Date.now() - 7 * 86400000));
    const failed = ctx.db.value(`SELECT COUNT(*) FROM auto_runs WHERE status IN ('failed','partial') AND retried_at IS NULL AND started_at >= ?`, since) || 0;
    if (!failed) return null;
    return { cards: [{ label: 'Luật tự động chạy lỗi trong 7 ngày', value: failed, link: '/automation?tab=runs&status=failed', tone: 'red', icon: 'git-merge' }] };
  },

  /** Bàn giao: luật đang chạy dưới danh nghĩa người nghỉ/điều chuyển chuyển sang người nhận bàn giao. */
  handover: async (ctx, { from, to, dryRun }) => {
    const rows = ctx.db.all('SELECT id FROM auto_rules WHERE run_as = ? AND deleted_at IS NULL', from);
    if (!dryRun && rows.length) ctx.db.run('UPDATE auto_rules SET run_as = ?, updated_at = ? WHERE run_as = ? AND deleted_at IS NULL', to, now(), from);
    return { label: 'Luật liên kết tự động (người chạy luật)', count: rows.length };
  },
};
