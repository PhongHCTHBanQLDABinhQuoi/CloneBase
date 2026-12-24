'use strict';
/**
 * Module TIẾP CÔNG DÂN – ĐƠN THƯ (Phòng HCTH, Tổ Tiếp dân):
 *  - Lịch tiếp công dân: định kỳ của lãnh đạo Ban, thường xuyên của Tổ Tiếp dân, đột xuất; người chủ trì, người tiếp; tạo lịch lặp.
 *  - Sổ tiếp công dân: lượt tiếp, công dân (CCCD là dữ liệu nhạy cảm), đoàn đông người (số người, người đại diện), nội dung,
 *    phân loại, hướng xử lý, người tiếp; in sổ, xuất Excel.
 *  - Sổ đơn thư: nguồn tiếp nhận, người đứng đơn (một hoặc nhiều), dự án liên quan, phân loại (khiếu nại, tố cáo, kiến nghị,
 *    phản ánh; đơn nhiều nội dung), phát hiện đơn trùng/gửi nhiều lần, điều kiện xử lý, thẩm quyền.
 *  - Xử lý: thụ lý, không thụ lý, hướng dẫn, chuyển đơn, trả đơn, lưu đơn, rút đơn, tạm đình chỉ, đình chỉ, gia hạn; giao người/phòng
 *    xử lý (tạo công việc), phiếu quy trình 3A/3B; thời hạn theo loại đơn, ngày làm việc hoặc ngày lịch (cấu hình); nhắc hạn, quá hạn
 *    hằng ngày; tống đạt; kết quả giải quyết; khiếu nại tiếp, khởi kiện.
 *  - Văn bản mẫu (HTML in mặc định + mẫu .docx do quản trị tải lên), báo cáo định kỳ, tra cứu công khai bằng mã (mặc định tắt).
 *
 * Dữ liệu công dân KHÔNG đưa vào tìm kiếm toàn cục (module không khai báo search), thông báo, nhật ký hệ thống, sự kiện liên module.
 */
const { makeService } = require('./service');
const { buildRoutes } = require('./routes');
const { publicRoutes } = require('./public');
const C = require('./constants');
const { now, today } = require('../../core/http');

const { PERM } = C;

module.exports = {
  id: 'citizen',
  name: 'Tiếp công dân – Đơn thư',
  icon: 'users',
  order: 45,
  nav: [{ path: '/citizen', label: 'Tiếp công dân – Đơn thư', icon: 'users', order: 45 }],
  permissions: [
    { code: PERM.view, name: 'Xem sổ tiếp công dân, sổ đơn thư, báo cáo (thông tin công dân)' },
    { code: PERM.receive, name: 'Tiếp công dân, tiếp nhận và vào sổ đơn thư (Tổ Tiếp dân); xem đầy đủ số CCCD' },
    { code: PERM.handle, name: 'Xử lý đơn: thụ lý, không thụ lý, hướng dẫn, chuyển, trả, lưu, đình chỉ, gia hạn, giao xử lý' },
    { code: PERM.manage, name: 'Quản lý công tác tiếp công dân: cấu hình thời hạn, mẫu văn bản, xóa bản ghi, điều chỉnh hạn, mở lại đơn' },
    { code: PERM.secret, name: 'Xem danh tính người tố cáo và bản ghi được giữ bí mật (quyền đặc biệt)' },
  ],
  roleDefaults: {
    citizen_officer: [PERM.view, PERM.receive, PERM.handle, PERM.manage, PERM.secret],
    director: [PERM.view, PERM.handle, PERM.secret],
    manager: [], hr: [], clerk: [], staff: [],
  },
  migrations: [
    {
      id: '001_init',
      sql: `
CREATE TABLE IF NOT EXISTS ct_schedules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,                       -- regular | periodic | adhoc
  title TEXT, date TEXT NOT NULL, start_time TEXT NOT NULL, end_time TEXT NOT NULL, location TEXT,
  host_id INTEGER, member_ids TEXT NOT NULL DEFAULT '[]', status TEXT NOT NULL DEFAULT 'planned', note TEXT, series_id TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_ct_sched_date ON ct_schedules(date);
CREATE INDEX IF NOT EXISTS idx_ct_sched_series ON ct_schedules(series_id);

CREATE TABLE IF NOT EXISTS ct_receptions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT, code_year INTEGER, code_seq INTEGER,
  received_at TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'regular', schedule_id INTEGER,
  receiver_id INTEGER, host_id INTEGER, co_receivers TEXT NOT NULL DEFAULT '[]',
  full_name TEXT, address TEXT, id_number TEXT, phone TEXT, name_norm TEXT, id_norm TEXT,
  is_group INTEGER NOT NULL DEFAULT 0, group_size INTEGER, representatives TEXT NOT NULL DEFAULT '[]',
  category TEXT NOT NULL, field TEXT, project_ref TEXT, project_name TEXT,
  content TEXT NOT NULL, result TEXT NOT NULL, result_note TEXT, refuse_reason TEXT, to_org TEXT,
  confidential INTEGER NOT NULL DEFAULT 0, petition_id INTEGER,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT, deleted_by INTEGER);
CREATE INDEX IF NOT EXISTS idx_ct_rec_time ON ct_receptions(received_at);
CREATE INDEX IF NOT EXISTS idx_ct_rec_name ON ct_receptions(name_norm);
CREATE INDEX IF NOT EXISTS idx_ct_rec_idn ON ct_receptions(id_norm);
CREATE UNIQUE INDEX IF NOT EXISTS idx_ct_rec_code ON ct_receptions(code_year, code_seq);

CREATE TABLE IF NOT EXISTS ct_petitions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT, code_year INTEGER, code_seq INTEGER, lookup_code TEXT,
  received_date TEXT NOT NULL, source TEXT NOT NULL, source_org TEXT, source_doc_no TEXT, source_doc_date TEXT, reception_id INTEGER,
  petitioner_kind TEXT NOT NULL DEFAULT 'individual', group_size INTEGER,
  category TEXT NOT NULL, complaint_round INTEGER NOT NULL DEFAULT 1, is_multi INTEGER NOT NULL DEFAULT 0, categories TEXT,
  field TEXT, project_ref TEXT, project_name TEXT, summary TEXT NOT NULL,
  confidential INTEGER NOT NULL DEFAULT 0, anonymous INTEGER NOT NULL DEFAULT 0,
  conditions TEXT, eligible INTEGER, decision_known_date TEXT,
  authority TEXT, authority_org TEXT, duplicate_of INTEGER, times_sent INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'new',
  initial_due TEXT, initial_extended INTEGER NOT NULL DEFAULT 0,
  accepted_date TEXT, accept_doc_no TEXT, accept_doc_date TEXT, resolve_due TEXT,
  is_complex INTEGER NOT NULL DEFAULT 0, ext_count INTEGER NOT NULL DEFAULT 0, suspended_at TEXT, suspended_days INTEGER NOT NULL DEFAULT 0,
  handler_id INTEGER, handler_dept_id INTEGER, task_id INTEGER, workflow_job_id INTEGER,
  result_kind TEXT, result_doc_no TEXT, result_doc_date TEXT, result_summary TEXT, resolved_date TEXT,
  closed_at TEXT, closed_due TEXT, close_reason TEXT, close_to_org TEXT, close_doc_no TEXT, close_doc_date TEXT,
  prev_petition_id INTEGER, next_petition_id INTEGER,
  reminded_due TEXT, overdue_notified_due TEXT, note TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT, deleted_by INTEGER, delete_reason TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS idx_ct_pet_code ON ct_petitions(code_year, code_seq);
CREATE UNIQUE INDEX IF NOT EXISTS idx_ct_pet_lookup ON ct_petitions(lookup_code);
CREATE INDEX IF NOT EXISTS idx_ct_pet_status ON ct_petitions(status);
CREATE INDEX IF NOT EXISTS idx_ct_pet_handler ON ct_petitions(handler_id, status);
CREATE INDEX IF NOT EXISTS idx_ct_pet_received ON ct_petitions(received_date);

CREATE TABLE IF NOT EXISTS ct_petitioners (
  id INTEGER PRIMARY KEY AUTOINCREMENT, petition_id INTEGER NOT NULL, sort_order INTEGER DEFAULT 0,
  full_name TEXT, id_number TEXT, address TEXT, phone TEXT, is_representative INTEGER NOT NULL DEFAULT 0,
  name_norm TEXT, id_norm TEXT);
CREATE INDEX IF NOT EXISTS idx_ct_ptr_pet ON ct_petitioners(petition_id);
CREATE INDEX IF NOT EXISTS idx_ct_ptr_name ON ct_petitioners(name_norm);
CREATE INDEX IF NOT EXISTS idx_ct_ptr_idn ON ct_petitioners(id_norm);

CREATE TABLE IF NOT EXISTS ct_deliveries (
  id INTEGER PRIMARY KEY AUTOINCREMENT, petition_id INTEGER NOT NULL,
  doc_kind TEXT NOT NULL, doc_no TEXT, doc_date TEXT, method TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending',
  delivered_date TEXT, recipient TEXT, tracking_no TEXT, note TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_ct_del_pet ON ct_deliveries(petition_id);

CREATE TABLE IF NOT EXISTS ct_followups (
  id INTEGER PRIMARY KEY AUTOINCREMENT, petition_id INTEGER NOT NULL, kind TEXT NOT NULL, date TEXT NOT NULL,
  org TEXT, note TEXT, next_petition_id INTEGER, created_by INTEGER, created_at TEXT);
CREATE INDEX IF NOT EXISTS idx_ct_fu_pet ON ct_followups(petition_id);
CREATE INDEX IF NOT EXISTS idx_ct_fu_date ON ct_followups(date);

CREATE TABLE IF NOT EXISTS ct_templates (
  id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT NOT NULL, name TEXT, file_id INTEGER NOT NULL, note TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_ct_tpl_code ON ct_templates(code);

CREATE TABLE IF NOT EXISTS ct_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT NOT NULL, entity_id INTEGER NOT NULL, user_id INTEGER,
  action TEXT, text TEXT, created_at TEXT);
CREATE INDEX IF NOT EXISTS idx_ct_hist ON ct_history(entity, entity_id);
`,
    },
    {
      // Vai trò nghiệp vụ: cán bộ tiếp công dân, xử lý đơn thư (quản trị gán cho Tổ Tiếp dân và đầu mối Phòng HCTH)
      id: '002_role',
      up(db) {
        db.run(`INSERT INTO roles (code, name, description, is_system, created_at) VALUES (?, ?, ?, 0, ?) ON CONFLICT(code) DO NOTHING`,
          'citizen_officer', 'Cán bộ tiếp công dân, xử lý đơn thư',
          'Tổ Tiếp dân, Phòng HCTH: tiếp công dân, vào sổ đơn thư, xử lý đơn, theo dõi thời hạn, báo cáo; xem danh tính người tố cáo. Gán cho người được phân công (VD: bà Nguyễn Trần Anh Kim, ông Phùng Văn Dũng).',
          now());
      },
    },
  ],

  init(ctx) {
    const { db, entities, scheduler } = ctx;
    const svc = makeService(ctx);
    ctx.citizenService = svc;
    // canViewFile (hợp đồng của server/core/files.js): mở/tải TỆP của đơn, lượt tiếp cần xem được bản ghi VÀ được xem
    // danh tính — bản quét đơn tố cáo, biên bản tiếp có họ tên, chữ ký nên người bị che danh tính không được mở.
    const petitionFileOk = (user, id) => { const p = svc.getPetition(id); return !!p && svc.canViewPetition(user, p) && svc.identityVisible(user, p); };
    const receptionFileOk = (user, id) => {
      const x = svc.getReception(id);
      return !!x && svc.canViewReception(user, x) && svc.identityVisible(user, svc.receptionVisRec(user, x));
    };
    entities.register('citizen_petition', {
      canView: (user, id) => svc.canViewPetition(user, svc.getPetition(id)),
      canViewFile: petitionFileOk,
      canComment: () => false,
      canAttach: () => false, // tệp tải qua /api/citizen/... (không ghi tên tệp vào nhật ký hệ thống)
      canDeleteFile: () => false,
      title: (id) => { const p = svc.getPetition(id); return p ? `Đơn ${p.code}` : `Đơn #${id}`; },
      link: (id) => `/citizen/petitions/${id}`,
      watchers: () => [],
    });
    entities.register('citizen_reception', {
      canView: (user, id) => svc.canViewReception(user, svc.getReception(id)),
      canViewFile: receptionFileOk,
      canComment: () => false, canAttach: () => false, canDeleteFile: () => false,
      title: (id) => { const x = svc.getReception(id); return x ? `Lượt tiếp ${x.code}` : `Lượt tiếp #${id}`; },
      link: (id) => `/citizen/receptions/${id}`,
      watchers: () => [],
    });
    entities.register('citizen_template', {
      canView: (user) => svc.canManage(user) || ctx.rbac.can(user, PERM.manage) || svc.canSeeAll(user) || svc.canHandle(user),
      canComment: () => false, canAttach: () => false, canDeleteFile: () => false,
      title: () => 'Mẫu văn bản tiếp công dân', link: () => '/citizen/settings?tab=templates', watchers: () => [],
    });

    /** Nhắc trước hạn, cảnh báo quá hạn (mỗi hạn chỉ báo một lần). Thông báo chỉ có số vào sổ, loại đơn, hạn. */
    function deadlines() {
      const d = today();
      const c = svc.cfg();
      const soon = ctx.calendar.addWorkingDays(d, Number(c.remind_days) || 0);
      let reminded = 0; let overdue = 0;
      const officers = () => ctx.rbac.usersWithPerm(PERM.receive, { exact: true });
      const managers = () => ctx.rbac.usersWithPerm(PERM.manage, { exact: true });
      for (const p of db.all(`SELECT * FROM ct_petitions WHERE deleted_at IS NULL AND status IN ('new','processing')`)) {
        const due = svc.currentDue(p);
        if (!due) continue;
        const phase = p.status === 'new' ? 'xử lý ban đầu' : 'giải quyết';
        if (due < d) {
          if (p.overdue_notified_due === due) continue;
          if (!db.run('UPDATE ct_petitions SET overdue_notified_due = ? WHERE id = ? AND COALESCE(overdue_notified_due, \'\') <> ?', due, p.id, due).changes) continue;
          svc.notifyPetition([...(p.handler_id ? [p.handler_id] : officers()), ...managers()], p,
            `${svc.safeTitle(p)} đã quá hạn ${phase}`, `Hạn ${phase}: ${svc.fmtVn(due)}`, null, 'citizen.overdue', true);
          overdue++;
        } else if (due <= soon) {
          if (p.reminded_due === due) continue;
          if (!db.run('UPDATE ct_petitions SET reminded_due = ? WHERE id = ? AND COALESCE(reminded_due, \'\') <> ?', due, p.id, due).changes) continue;
          svc.notifyPetition(p.handler_id ? [p.handler_id] : officers(), p,
            `${svc.safeTitle(p)} sắp đến hạn ${phase}`, `Hạn ${phase}: ${svc.fmtVn(due)}`, null, 'citizen.deadline');
          reminded++;
        }
      }
      return { reminded, overdue, date: d };
    }
    ctx.citizenJobs = { deadlines };
    scheduler.daily('citizen.deadlines', '07:30', deadlines);

    // Công việc do module tạo được hoàn thành/hủy → ghi lịch sử đơn (không đổi trạng thái đơn)
    if (ctx.events) {
      ctx.events.on('task.status', ({ task, to, user } = {}) => {
        try {
          if (!task || task.source_type !== 'citizen_petition' || !task.source_id) return;
          const p = svc.getPetition(task.source_id);
          if (!p || p.task_id !== task.id) return;
          if (to === 'done') svc.hist('petition', p.id, user ? user.id : null, 'task', 'công việc xử lý đơn đã hoàn thành');
        } catch (e) { console.error('[citizen] task.status:', e.message); }
      });
    }
  },

  routes(r, ctx) { buildRoutes(r, ctx, ctx.citizenService); },
  publicRoutes(r, ctx) { publicRoutes(r, ctx); },

  /** Trang Tổng quan: đơn sắp đến hạn, quá hạn của tôi (không hiển thị thông tin công dân). */
  summary(ctx, user) {
    const svc = ctx.citizenService;
    if (!svc) return null;
    const { db } = ctx;
    const d = today();
    const soon = ctx.calendar.addWorkingDays(d, Number(svc.cfg().remind_days) || 0);
    const DUE = `(CASE status WHEN 'new' THEN initial_due WHEN 'processing' THEN resolve_due END)`;
    const mine = db.all(`SELECT * FROM ct_petitions WHERE deleted_at IS NULL AND handler_id = ? AND status IN ('new','processing') AND ${DUE} <= ?
                         ORDER BY ${DUE} LIMIT 8`, user.id, soon);
    const overdue = mine.filter((p) => svc.currentDue(p) < d).length;
    const dueSoon = mine.length - overdue;
    const cards = [];
    if (overdue) cards.push({ label: 'Đơn thư quá hạn của tôi', value: overdue, link: '/citizen/petitions?scope=mine&due=overdue', tone: 'red', icon: 'users' });
    if (dueSoon) cards.push({ label: 'Đơn thư sắp đến hạn của tôi', value: dueSoon, link: '/citizen/petitions?scope=mine&due=soon', tone: 'orange', icon: 'users' });
    if (svc.canReceive(user)) {
      const pending = db.value(`SELECT COUNT(*) FROM ct_petitions WHERE deleted_at IS NULL AND status = 'new' AND handler_id IS NULL`);
      if (pending) cards.push({ label: 'Đơn mới chờ phân loại, giao xử lý', value: pending, link: '/citizen/petitions?status=new', tone: 'blue', icon: 'inbox' });
    }
    const lists = mine.length ? [{
      title: 'Đơn thư sắp đến hạn, quá hạn của tôi', link: '/citizen/petitions?scope=mine&sort=due', icon: 'users', emptyText: 'Không có đơn sắp đến hạn',
      items: mine.map((p) => {
        const due = svc.currentDue(p);
        return {
          title: svc.safeTitle(p), subtitle: `${p.status === 'new' ? 'Hạn xử lý ban đầu' : 'Hạn giải quyết'} ${svc.fmtVn(due)}`,
          link: `/citizen/petitions/${p.id}`, badge: due < d ? 'Quá hạn' : 'Sắp đến hạn', badgeColor: due < d ? 'red' : 'orange',
        };
      }),
    }] : [];
    if (!cards.length && !lists.length) return null;
    return { cards, lists };
  },

  /**
   * Bàn giao khi nhân sự nghỉ/điều chuyển: chuyển đơn đang mở người `from` đang xử lý sang `to`,
   * và lịch tiếp công dân sắp tới người `from` chủ trì. Không chuyển công việc (module Công việc tự bàn giao).
   */
  async handover(ctx, { from, to, dryRun, actor }) {
    const { db } = ctx;
    const svc = ctx.citizenService;
    const d = today();
    const pets = db.all(`SELECT * FROM ct_petitions WHERE deleted_at IS NULL AND handler_id = ? AND status IN ('new','processing','suspended')`, from);
    const scheds = db.all(`SELECT id FROM ct_schedules WHERE deleted_at IS NULL AND status = 'planned' AND date >= ? AND host_id = ?`, d, from);
    const count = pets.length + scheds.length;
    if (!dryRun && count && to) {
      const t = now();
      db.tx(() => {
        for (const p of pets) {
          db.update('ct_petitions', p.id, { handler_id: to, updated_at: t });
          svc.hist('petition', p.id, actor ? actor.id : null, 'assign', `bàn giao xử lý từ ${svc.userName(from)} sang ${svc.userName(to)}`);
        }
        for (const s of scheds) db.update('ct_schedules', s.id, { host_id: to, updated_at: t });
      });
      ctx.notify.send([to], {
        type: 'citizen.assign', title: `Bạn được bàn giao ${pets.length} đơn thư đang xử lý${scheds.length ? `, ${scheds.length} buổi lịch tiếp công dân` : ''}`,
        body: `Bàn giao từ ${svc.userName(from)}`, link: '/citizen/petitions?scope=mine', actorId: actor ? actor.id : null,
      });
    }
    return { label: 'Đơn thư đang xử lý, lịch tiếp công dân chủ trì', count };
  },
};
