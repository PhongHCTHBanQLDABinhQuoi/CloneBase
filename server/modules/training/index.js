'use strict';
/**
 * Module ĐÀO TẠO – BỒI DƯỠNG:
 *  - Kế hoạch đào tạo, bồi dưỡng năm: khóa, lớp, đối tượng, thời gian, kinh phí dự kiến, trạng thái; trình và duyệt.
 *  - Khóa học nội bộ: bài học (văn bản soạn sẵn, tệp PDF/video, liên kết), thứ tự, bắt buộc hoặc tùy chọn; ghi danh theo phòng,
 *    vị trí (chức danh), danh sách hoặc tự ghi danh; hạn hoàn thành; nhắc tự động trước hạn và khi quá hạn.
 *  - Bài kiểm tra: ngân hàng câu hỏi (một đáp án, nhiều đáp án, đúng/sai, tự luận ngắn chấm tay), rút và trộn câu, thời gian,
 *    số lần làm, điểm đạt; chấm tự động; người chấm tự luận. Đáp án đúng không gửi xuống trình duyệt trước khi nộp bài.
 *  - Tiến độ, kết quả; chứng nhận hoàn thành in theo mẫu (HTML, cấu hình được); ghi kết quả vào bảng hrm_trainings
 *    (hồ sơ đào tạo – bồi dưỡng của module Hồ sơ nhân sự) khi hoàn thành.
 *  - Tài liệu, quy chế mới cần xác nhận đã đọc kèm câu hỏi kiểm tra ngắn (loại khóa "policy").
 *  - Báo cáo theo người, phòng, khóa; xuất Excel.
 */
const { makeService, PERM, COURSE_STATUS } = require('./service');
const schema = require('./schema');
const { buildRoutes } = require('./routes');
const { today } = require('../../core/http');

module.exports = {
  id: 'training',
  name: 'Đào tạo – Bồi dưỡng',
  icon: 'book',
  order: 84,
  nav: [{ path: '/training', label: 'Đào tạo – Bồi dưỡng', icon: 'book', order: 84, perm: PERM.view }],
  permissions: [
    { code: PERM.view, name: 'Học các khóa được ghi danh, tự ghi danh, làm bài kiểm tra, xem chứng nhận của mình' },
    { code: PERM.manage, name: 'Quản lý đào tạo, bồi dưỡng: kế hoạch năm, khóa học, ngân hàng câu hỏi, ghi danh, chấm, báo cáo (Phòng HCTH)' },
  ],
  roleDefaults: {
    director: [PERM.view], manager: [PERM.view], hr: [PERM.view, PERM.manage], clerk: [PERM.view], staff: [PERM.view],
  },
  migrations: schema,

  seed(ctx) {
    if (ctx.settings.get('training.config', null) === null) ctx.settings.set('training.config', makeService(ctx).DEFAULT_CFG);
  },

  init(ctx) {
    const svc = makeService(ctx);
    ctx.trainingService = svc;
    const { db, entities, scheduler } = ctx;
    const lessonCourse = (lid) => (db.get('SELECT course_id FROM tr_lessons WHERE id = ?', lid) || {}).course_id;
    // Tệp bài học (PDF, video): học viên đã ghi danh, người chấm và người quản lý đào tạo
    entities.register('tr_lesson', {
      canView: (user, lid) => { const c = svc.getCourse(lessonCourse(lid)); return !!c && svc.learnerAccess(user, c).content; },
      canComment: () => false,
      canAttach: (user) => svc.canManage(user),
      canDeleteFile: (user) => svc.canManage(user),
      title: (lid) => { const l = db.get('SELECT title FROM tr_lessons WHERE id = ?', lid); return l ? `Bài học: ${l.title}` : `Bài học #${lid}`; },
      link: (lid) => `/training/learn/${lessonCourse(lid) || ''}`,
      watchers: () => [],
    });
    // Hỏi đáp trong khóa học
    entities.register('tr_course', {
      canView: (user, cid) => { const c = svc.getCourse(cid); return !!c && (svc.learnerAccess(user, c).content || (c.status === 'published' && !!c.self_enroll)); },
      canComment: (user, cid) => { const c = svc.getCourse(cid); return !!c && svc.learnerAccess(user, c).content; },
      canAttach: (user, cid) => { const c = svc.getCourse(cid); return !!c && svc.learnerAccess(user, c).content; },
      title: (cid) => { const c = svc.getCourse(cid); return c ? `Khóa học: ${c.title}` : `Khóa học #${cid}`; },
      link: (cid) => `/training/learn/${cid}`,
      watchers: (cid) => db.all('SELECT user_id FROM tr_course_graders WHERE course_id = ?', cid).map((r) => r.user_id),
    });
    entities.register('tr_plan', {
      canView: (user) => svc.canManage(user) || svc.isLeader(user) || (user.managedDeptIds || []).length > 0,
      canAttach: (user) => svc.canManage(user),
      title: (id) => { const p = db.get('SELECT title FROM tr_plans WHERE id = ?', id); return p ? `Kế hoạch đào tạo: ${p.title}` : `Kế hoạch đào tạo #${id}`; },
      link: (id) => `/training/plans/${id}`,
      watchers: () => [],
    });
    scheduler.daily('training.remind', '07:30', () => svc.runReminders());
    scheduler.every('training.expire_attempts', 10 * 60 * 1000, () => svc.expireAll());
  },

  routes(r, ctx) { buildRoutes(r, ctx, ctx.trainingService); },

  summary(ctx, user) {
    const svc = ctx.trainingService;
    if (!svc) return null;
    const { db } = ctx;
    const td = today();
    const todo = db.all(`SELECT e.*, c.title, c.kind FROM tr_enrollments e JOIN tr_courses c ON c.id = e.course_id AND c.deleted_at IS NULL AND c.status = 'published'
                         WHERE e.user_id = ? AND e.status = 'active' ORDER BY COALESCE(e.due_date, '9999'), e.id LIMIT 20`, user.id);
    const cards = []; const lists = [];
    if (todo.length) {
      const overdue = todo.filter((e) => e.due_date && e.due_date < td).length;
      cards.push({ label: 'Khóa học tôi cần hoàn thành', value: todo.length, link: '/training', tone: overdue ? 'red' : 'orange', icon: 'book' });
      lists.push({
        title: 'Khóa học, tài liệu cần hoàn thành', link: '/training', icon: 'book', emptyText: 'Không có khóa học cần hoàn thành',
        items: todo.slice(0, 8).map((e) => ({
          title: e.title, subtitle: `${e.kind === 'policy' ? 'Đọc và xác nhận' : 'Khóa học'}, tiến độ ${e.progress_pct}%${e.due_date ? `, hạn ${svc.fmtD(e.due_date)}` : ''}`,
          link: `/training/learn/${e.course_id}`, badge: e.due_date && e.due_date < td ? 'Quá hạn' : (e.due_date ? `Hạn ${svc.fmtD(e.due_date)}` : 'Đang học'), badgeColor: e.due_date && e.due_date < td ? 'red' : 'blue',
        })),
      });
    }
    const gids = svc.canManage(user) ? null : svc.graderCourseIds(user.id);
    if (!gids || gids.length) {
      const n = db.value(`SELECT COUNT(*) FROM tr_attempts a JOIN tr_quizzes q ON q.id = a.quiz_id WHERE a.status = 'pending_grading' ${gids ? `AND q.course_id IN (${gids.map(() => '?').join(',')})` : ''}`, ...(gids || []));
      if (n) cards.push({ label: 'Bài kiểm tra tự luận chờ chấm', value: n, link: '/training/grading', tone: 'orange', icon: 'book' });
    }
    if (svc.isLeader(user)) {
      const n = db.value(`SELECT COUNT(*) FROM tr_plans WHERE deleted_at IS NULL AND status = 'submitted'`);
      if (n) cards.push({ label: 'Kế hoạch đào tạo chờ duyệt', value: n, link: '/training/plans', tone: 'red', icon: 'book' });
    }
    if (!cards.length) return null;
    return { cards, lists };
  },

  search(ctx, user, q) {
    const svc = ctx.trainingService;
    if (!svc) return [];
    const manage = svc.canManage(user);
    return ctx.db.all(`SELECT c.id, c.title, c.code, c.kind, c.status FROM tr_courses c WHERE c.deleted_at IS NULL AND (c.title LIKE ? OR c.code LIKE ?)
                       ${manage ? '' : `AND c.status = 'published' AND (c.self_enroll = 1 OR EXISTS (SELECT 1 FROM tr_enrollments e WHERE e.course_id = c.id AND e.user_id = ? AND e.status <> 'cancelled'))`}
                       ORDER BY c.id DESC LIMIT 8`, `%${q}%`, `%${q}%`, ...(manage ? [] : [user.id]))
      .map((c) => ({ type: 'Đào tạo – Bồi dưỡng', title: c.title, subtitle: `${c.code || ''}, ${COURSE_STATUS[c.status]}`, link: manage ? `/training/courses/${c.id}` : `/training/learn/${c.id}` }));
  },

  portal(ctx, user) {
    const svc = ctx.trainingService;
    if (!svc) return null;
    const { db } = ctx;
    const td = today();
    const rows = db.all(`SELECT e.*, c.title FROM tr_enrollments e JOIN tr_courses c ON c.id = e.course_id AND c.deleted_at IS NULL AND c.status <> 'draft'
                         WHERE e.user_id = ? AND e.status <> 'cancelled' ORDER BY CASE e.status WHEN 'active' THEN 0 ELSE 1 END, COALESCE(e.due_date, '9999') LIMIT 30`, user.id);
    if (!rows.length) return null;
    const active = rows.filter((e) => e.status === 'active');
    const overdue = active.filter((e) => e.due_date && e.due_date < td).length;
    const items = [{ label: 'Đang học', value: active.length, link: '/training' }, { label: 'Đã hoàn thành', value: rows.length - active.length, link: '/training?tab=done', tone: 'green' }];
    if (overdue) items.push({ label: 'Quá hạn', value: overdue, link: '/training', tone: 'red' });
    return {
      title: 'Đào tạo – Bồi dưỡng', icon: 'book', link: '/training', order: 80, items,
      list: active.slice(0, 8).map((e) => ({ title: e.title, subtitle: `Tiến độ ${e.progress_pct}%${e.due_date ? `, hạn ${svc.fmtD(e.due_date)}` : ''}`, link: `/training/learn/${e.course_id}`, badge: e.due_date && e.due_date < td ? 'Quá hạn' : null, badgeColor: 'red' })),
      empty: 'Không có khóa học đang học',
    };
  },

  /** Bàn giao: vai trò người chấm tự luận của các khóa chưa lưu trữ. */
  handover: async (ctx, { from, to, dryRun } = {}) => {
    const { db } = ctx;
    from = Number(from); to = Number(to);
    const rows = db.all(`SELECT g.course_id FROM tr_course_graders g JOIN tr_courses c ON c.id = g.course_id WHERE g.user_id = ? AND c.deleted_at IS NULL AND c.status <> 'archived'`, from);
    if (!dryRun && to && rows.length) {
      db.tx(() => {
        for (const r of rows) {
          db.run('INSERT OR IGNORE INTO tr_course_graders (course_id, user_id) VALUES (?, ?)', r.course_id, to);
          db.run('DELETE FROM tr_course_graders WHERE course_id = ? AND user_id = ?', r.course_id, from);
        }
      });
    }
    return { label: 'Người chấm tự luận của khóa học đào tạo', count: rows.length };
  },
};
