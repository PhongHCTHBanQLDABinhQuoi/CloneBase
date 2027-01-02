'use strict';
/**
 * Module MỤC TIÊU (tương đương Base Goal / OKR):
 *  kỳ mục tiêu (năm, quý, tháng; mở/đóng), cây mục tiêu cấp Ban → phòng → cá nhân (căn chỉnh mục tiêu cha – con),
 *  kết quả then chốt (số lượng / phần trăm / có-không; đầu – đích – hiện tại, đơn vị, trọng số; tùy chọn tự tính theo
 *  công việc liên kết), check-in (giá trị, ghi chú, mức tự tin) có lịch sử và nhắc định kỳ, tiến độ tự tính lan lên mục tiêu cha,
 *  bình luận và tệp đính kèm dùng chung.
 *
 * Quyền: lãnh đạo Ban (vai trò director) tạo mục tiêu cấp Ban; người phụ trách phòng (rbac.managedDeptIds) tạo mục tiêu
 * của phòng; ai cũng tạo mục tiêu cá nhân của mình (người quản lý tạo được cho nhân sự mình quản lý); goals.manage = quản trị phân hệ.
 */
const S = require('./service');
const { buildRoutes } = require('./routes');
const EXT = require('./ext');
const { today } = require('../../core/http');

module.exports = {
  id: 'goals',
  name: 'Mục tiêu',
  icon: 'target',
  order: 12,
  nav: [{ path: '/goals', label: 'Mục tiêu', icon: 'target', order: 12 }],
  permissions: [
    { code: S.PERM.manage, name: 'Quản trị phân hệ Mục tiêu (kỳ mục tiêu, sửa và xóa mọi mục tiêu)' },
  ],
  roleDefaults: { director: [], manager: [], hr: [], clerk: [], staff: [] },

  migrations: [{
    id: '001_init',
    sql: `
CREATE TABLE IF NOT EXISTS gl_periods (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'quarter',
  year INTEGER NOT NULL, quarter INTEGER, month INTEGER, start_date TEXT NOT NULL, end_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open', note TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_gl_periods_dates ON gl_periods(start_date, end_date);
CREATE TABLE IF NOT EXISTS gl_goals (
  id INTEGER PRIMARY KEY AUTOINCREMENT, period_id INTEGER NOT NULL, parent_id INTEGER,
  level TEXT NOT NULL DEFAULT 'personal', department_id INTEGER, owner_id INTEGER NOT NULL,
  title TEXT NOT NULL, description TEXT, weight REAL NOT NULL DEFAULT 1,
  progress_mode TEXT NOT NULL DEFAULT 'auto', progress REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active', visibility TEXT NOT NULL DEFAULT 'public',
  confidence TEXT, checkin_freq TEXT NOT NULL DEFAULT 'weekly', last_checkin_at TEXT, reminded_at TEXT,
  sort_order INTEGER DEFAULT 0, created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_gl_goals_period ON gl_goals(period_id);
CREATE INDEX IF NOT EXISTS idx_gl_goals_parent ON gl_goals(parent_id);
CREATE INDEX IF NOT EXISTS idx_gl_goals_owner ON gl_goals(owner_id);
CREATE INDEX IF NOT EXISTS idx_gl_goals_dept ON gl_goals(department_id);
CREATE TABLE IF NOT EXISTS gl_key_results (
  id INTEGER PRIMARY KEY AUTOINCREMENT, goal_id INTEGER NOT NULL, title TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'number', start_value REAL NOT NULL DEFAULT 0, target_value REAL NOT NULL DEFAULT 100,
  current_value REAL NOT NULL DEFAULT 0, unit TEXT, weight REAL NOT NULL DEFAULT 1, owner_id INTEGER,
  auto_tasks INTEGER NOT NULL DEFAULT 0, progress REAL NOT NULL DEFAULT 0, due_date TEXT,
  sort_order INTEGER DEFAULT 0, last_checkin_at TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_gl_kr_goal ON gl_key_results(goal_id);
CREATE INDEX IF NOT EXISTS idx_gl_kr_owner ON gl_key_results(owner_id);
CREATE TABLE IF NOT EXISTS gl_kr_tasks (
  kr_id INTEGER NOT NULL, task_id INTEGER NOT NULL, created_by INTEGER, created_at TEXT,
  PRIMARY KEY (kr_id, task_id));
CREATE INDEX IF NOT EXISTS idx_gl_kr_tasks_task ON gl_kr_tasks(task_id);
CREATE TABLE IF NOT EXISTS gl_checkins (
  id INTEGER PRIMARY KEY AUTOINCREMENT, goal_id INTEGER NOT NULL, user_id INTEGER, confidence TEXT, note TEXT,
  progress_before REAL, progress_after REAL, created_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_gl_checkins_goal ON gl_checkins(goal_id);
CREATE TABLE IF NOT EXISTS gl_checkin_values (
  checkin_id INTEGER NOT NULL, kr_id INTEGER NOT NULL, value_before REAL, value_after REAL,
  progress_before REAL, progress_after REAL, PRIMARY KEY (checkin_id, kr_id));
`,
  }, {
    // Đợt 3: phạm vi nội bộ phòng/hạn chế + chia sẻ riêng, khóa cây mục tiêu theo kỳ, check-in hộ, lãnh đạo đánh giá (bảng điểm)
    id: '002_privacy_lock_review',
    sql: EXT.MIGRATION_SQL,
  }],

  /** Kỳ mặc định: năm hiện tại và quý hiện tại (đang mở). */
  seed(ctx) {
    const d = today();
    const y = Number(d.slice(0, 4)); const q = Math.floor((Number(d.slice(5, 7)) - 1) / 3) + 1;
    const t = ctx.now();
    for (const [kind, quarter] of [['year', null], ['quarter', q]]) {
      const rng = S.periodRange(kind, y, quarter, null);
      if (ctx.db.get('SELECT 1 FROM gl_periods WHERE kind = ? AND start_date = ? AND deleted_at IS NULL', kind, rng.start)) continue;
      ctx.db.insert('gl_periods', { name: rng.name, kind, year: y, quarter, start_date: rng.start, end_date: rng.end, status: 'open', created_at: t, updated_at: t });
    }
  },

  init(ctx) {
    const { entities, scheduler, calendar, db } = ctx;
    const svc = S.makeService(ctx);
    ctx.goalsService = svc;
    entities.register('goal', {
      canView: (user, id) => svc.canView(user, svc.getGoal(id)),
      canComment: (user, id) => svc.canView(user, svc.getGoal(id)),
      canAttach: (user, id) => { const g = svc.getGoal(id); return !!g && svc.canView(user, g) && svc.canCheckin(user, g); },
      title: (id) => (svc.getGoal(id) || {}).title || 'Mục tiêu',
      link: (id) => `/goals/${id}`,
      watchers: (id) => svc.watchers(id),
    });
    // Dòng 597 — bình luận gắn vào TỪNG LẦN check-in. Mỗi lần check-in vốn chỉ có ô `note` của chính
    // người check-in: lời của một người, không phải một cuộc trao đổi. Muốn bàn về một con số đã báo
    // thì phải bình luận ở mục tiêu, nơi chẳng ai biết đang nói tới lần báo nào.
    //
    // Quyền MƯỢN NGUYÊN của mục tiêu cha, không đặt luật mới: một lần check-in là một dòng trong lịch
    // sử của mục tiêu, không phải một thứ có quyền riêng. KHÔNG cho đính tệp — tệp vẫn thuộc về chính
    // mục tiêu; thêm một nơi treo tệp nữa chỉ làm người ta không biết tìm ở đâu.
    //
    // Bản Rust tương ứng: `crates/platform-web/src/goals/ext.rs` (`GoalCheckinEntity`) — sửa một bên
    // thì sửa cả bên kia.
    const goalCuaCheckin = (id) => {
      const r = db.get('SELECT goal_id FROM gl_checkins WHERE id = ? AND deleted_at IS NULL', id);
      return r ? svc.getGoal(r.goal_id) : null;
    };
    entities.register('goal_checkin', {
      canView: (user, id) => { const g = goalCuaCheckin(id); return !!g && svc.canView(user, g); },
      canComment: (user, id) => { const g = goalCuaCheckin(id); return !!g && svc.canView(user, g); },
      canAttach: () => false,
      title: (id) => { const g = goalCuaCheckin(id); return g ? `Check-in: ${g.title}` : 'Lần check-in'; },
      link: (id) => { const r = db.get('SELECT goal_id FROM gl_checkins WHERE id = ?', id); return r ? `/goals/${r.goal_id}` : '/goals'; },
      watchers: (id) => { const r = db.get('SELECT goal_id FROM gl_checkins WHERE id = ?', id); return r ? svc.watchers(r.goal_id) : []; },
    });

    // KR tự động theo công việc: công việc đổi trạng thái → tính lại KR liên kết và lan lên mục tiêu cha
    if (ctx.events) {
      ctx.events.on('task.status', ({ task }) => {
        if (!task) return;
        for (const r of db.all(`SELECT k.id FROM gl_kr_tasks x JOIN gl_key_results k ON k.id = x.kr_id
                                WHERE x.task_id = ? AND k.auto_tasks = 1 AND k.deleted_at IS NULL`, task.id)) svc.recalcKr(r.id);
      });
    }
    // Đối soát định kỳ (công việc bị xóa, thêm mới vào KR từ nơi khác) — 30 phút/lần
    scheduler.every('goals.recalc_tasks', 30 * 60 * 1000, () => svc.recalcAutoKrs());
    // Nhắc check-in — 08:30 mỗi ngày làm việc
    scheduler.daily('goals.checkin_remind', '08:30', () => {
      if (!calendar.isWorkingDay(today())) return;
      const n = svc.remindCheckins();
      if (n) ctx.audit.log(null, 'goal.checkin_remind', 'goal', null, `Nhắc check-in ${n} mục tiêu`);
    });
  },

  routes(r, ctx) {
    EXT.buildGoalsExtRoutes(r, ctx); // khóa cây, chia sẻ, đánh giá, bảng điểm, nhập/xuất Excel (ext.js) — khai báo trước /:id
    buildRoutes(r, ctx);
  },

  summary(ctx, user) {
    const { db } = ctx;
    const svc = ctx.goalsService;
    const td = today();
    const rows = db.all(`SELECT g.*, p.name AS period_name, p.status AS period_status, p.start_date AS p_start FROM gl_goals g
                         JOIN gl_periods p ON p.id = g.period_id AND p.deleted_at IS NULL AND p.status = 'open' AND p.end_date >= ? AND p.start_date <= ?
                         WHERE g.deleted_at IS NULL AND g.status = 'active'
                           AND (g.owner_id = ? OR EXISTS (SELECT 1 FROM gl_key_results k WHERE k.goal_id = g.id AND k.owner_id = ? AND k.deleted_at IS NULL))
                         ORDER BY g.progress, g.id`, td, td, user.id, user.id);
    if (!rows.length) return null;
    const periods = new Map();
    const need = rows.filter((g) => {
      if (!periods.has(g.period_id)) periods.set(g.period_id, svc.getPeriod(g.period_id));
      return svc.needsCheckin(g, periods.get(g.period_id));
    });
    const avg = Math.round(rows.reduce((a, g) => a + (g.progress || 0), 0) / rows.length);
    const CONF = { on_track: ['Đúng hướng', 'green'], at_risk: ['Có rủi ro', 'orange'], off_track: ['Chệch hướng', 'red'] };
    return {
      cards: [
        { label: 'Mục tiêu đến hạn check-in', value: need.length, link: '/goals?tab=mine', tone: need.length ? 'orange' : 'green', icon: 'target' },
        { label: 'Tiến độ bình quân mục tiêu của tôi', value: `${avg}%`, link: '/goals?tab=mine', tone: 'blue', icon: 'target', kind: 'info' },
      ],
      lists: [{
        title: 'Mục tiêu của tôi', link: '/goals?tab=mine', icon: 'target', emptyText: 'Chưa có mục tiêu',
        items: rows.slice(0, 8).map((g) => ({
          title: g.title, link: `/goals/${g.id}`,
          subtitle: `${S.LEVEL[g.level]}, ${g.period_name}, tiến độ ${Math.round(g.progress)}%`,
          badge: need.includes(g) ? 'Đến hạn check-in' : (CONF[g.confidence] || ['Chưa check-in'])[0],
          badgeColor: need.includes(g) ? 'orange' : (CONF[g.confidence] || [null, 'gray'])[1],
        })),
      }],
    };
  },

  search(ctx, user, q) {
    const svc = ctx.goalsService;
    return ctx.db.all(`SELECT g.*, p.name AS period_name FROM gl_goals g JOIN gl_periods p ON p.id = g.period_id AND p.deleted_at IS NULL
                       WHERE g.deleted_at IS NULL AND (g.title LIKE ? OR g.description LIKE ?) ORDER BY g.id DESC LIMIT 40`, `%${q}%`, `%${q}%`)
      .filter((g) => svc.canView(user, g)).slice(0, 10)
      .map((g) => ({ type: 'Mục tiêu', title: g.title, subtitle: `${S.LEVEL[g.level]}, ${g.period_name}, tiến độ ${Math.round(g.progress)}%`, link: `/goals/${g.id}` }));
  },
};
