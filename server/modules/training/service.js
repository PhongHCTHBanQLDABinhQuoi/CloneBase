'use strict';
/**
 * Nghiệp vụ module ĐÀO TẠO – BỒI DƯỠNG: cấu hình, phân quyền (quản lý, người chấm tự luận, học viên), ghi danh,
 * tiến độ, bài kiểm tra (rút câu, trộn câu/đáp án, chấm tự động, không lộ đáp án trước khi nộp), hoàn thành khóa,
 * cấp số chứng nhận, ghi kết quả vào hồ sơ đào tạo của module Hồ sơ nhân sự.
 */
const crypto = require('crypto');
const { now, today, badRequest } = require('../../core/http');

const PERM = { view: 'training.view', manage: 'training.manage' };
const PLAN_STATUS = { draft: 'Đang soạn', submitted: 'Chờ duyệt', approved: 'Đã duyệt', rejected: 'Không duyệt' };
const ITEM_KINDS = { internal: 'Nội bộ (Ban tổ chức)', external: 'Cử đi học (đơn vị ngoài)', online: 'Trực tuyến' };
const ITEM_STATUS = { planned: 'Theo kế hoạch', ongoing: 'Đang thực hiện', done: 'Đã hoàn thành', cancelled: 'Hủy' };
const COURSE_KINDS = { course: 'Khóa học', policy: 'Tài liệu, quy chế cần xác nhận đã đọc' };
const COURSE_STATUS = { draft: 'Đang soạn', published: 'Đang mở', archived: 'Đã lưu trữ' };
const LESSON_KINDS = { text: 'Văn bản soạn sẵn', file: 'Tệp PDF, tài liệu', video: 'Video', link: 'Liên kết' };
const Q_TYPES = { single: 'Một đáp án', multi: 'Nhiều đáp án', truefalse: 'Đúng hoặc sai', short: 'Tự luận ngắn (chấm tay)' };
const ENR_STATUS = { active: 'Đang học', completed: 'Đã hoàn thành', cancelled: 'Đã hủy ghi danh' };
const TF_OPTIONS = [{ id: 'true', text: 'Đúng' }, { id: 'false', text: 'Sai' }];
const LEGAL_BASIS = 'Nghị định 101/2017/NĐ-CP (sửa đổi bởi Nghị định 89/2021/NĐ-CP) về đào tạo, bồi dưỡng cán bộ, công chức, viên chức; '
  + 'quy định về đào tạo, bồi dưỡng viên chức tại Nghị định 259/2026/NĐ-CP (nếu áp dụng) — HCTH xác nhận văn bản hiện hành.';

const DEFAULT_CFG = {
  remind_days: 3,                 // nhắc trước hạn hoàn thành (ngày)
  default_due_days: 30,           // hạn hoàn thành mặc định kể từ ngày ghi danh
  default_pass_percent: 70,       // điểm đạt mặc định của bài kiểm tra (%)
  notify_manager_overdue: false,  // báo trưởng phòng khi học viên quá hạn
  hrm_sync: true,                 // ghi kết quả vào hồ sơ đào tạo của module Hồ sơ nhân sự
  cert_prefix: 'CN',
};
const DEFAULT_CERT = {
  title: 'GIẤY CHỨNG NHẬN',
  subtitle: 'Hoàn thành chương trình đào tạo, bồi dưỡng',
  body: 'Chứng nhận Ông/Bà: {{ho_ten}}\nChức vụ, vị trí: {{chuc_danh}}, {{phong}}\nĐã hoàn thành {{khoa_hoc}} ({{so_gio}} giờ) do {{co_quan}} tổ chức.\nKết quả: {{ket_qua}}.',
  signer_title: 'GIÁM ĐỐC', signer_name: '', place: 'Bình Quới',
};
const CERT_VARS = {
  ho_ten: 'Họ và tên', chuc_danh: 'Chức vụ, vị trí', phong: 'Phòng', khoa_hoc: 'Tên khóa học', so_gio: 'Số giờ', ket_qua: 'Kết quả (điểm, đạt)',
  ngay_hoan_thanh: 'Ngày hoàn thành', so_chung_nhan: 'Số chứng nhận', co_quan: 'Tên cơ quan',
};

const fmtD = (s) => (s ? `${String(s).slice(8, 10)}/${String(s).slice(5, 7)}/${String(s).slice(0, 4)}` : '');
const parseJ = (s, d) => { try { const v = JSON.parse(s); return v === null || v === undefined ? d : v; } catch { return d; } };
const shuffle = (arr) => { const a = [...arr]; for (let i = a.length - 1; i > 0; i--) { const j = crypto.randomInt(0, i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const addDaysYmd = (ymd, n) => { const [y, m, d] = ymd.split('-').map(Number); const dt = new Date(y, m - 1, d + n); return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`; };
const GRACE_MS = 60 * 1000;

function makeService(ctx) {
  const { db, rbac, settings, notify } = ctx;
  const T = () => now();

  const cfg = () => ({ ...DEFAULT_CFG, ...(settings.get('training.config', {}) || {}) });
  const certTemplate = () => ({ ...DEFAULT_CERT, ...(settings.get('training.certificate', {}) || {}) });

  // ------------------------------------------------------------------ Phân quyền
  const canManage = (user) => rbac.can(user, PERM.manage);
  const isLeader = (user) => !!user && (user.roles.includes('director') || user.id === rbac.directorId());
  const isGrader = (user, courseId) => !!db.get('SELECT 1 FROM tr_course_graders WHERE course_id = ? AND user_id = ?', courseId, user.id);
  const canGrade = (user, courseId) => canManage(user) || isGrader(user, courseId);
  const graderCourseIds = (uid) => db.all('SELECT course_id FROM tr_course_graders WHERE user_id = ?', uid).map((r) => r.course_id);
  const enrollmentOf = (courseId, uid) => db.get('SELECT * FROM tr_enrollments WHERE course_id = ? AND user_id = ?', courseId, uid);
  /** Học viên xem nội dung khóa: đã ghi danh (chưa hủy), hoặc khóa đang mở cho tự ghi danh (chỉ xem giới thiệu). */
  function learnerAccess(user, course) {
    const e = enrollmentOf(course.id, user.id);
    const enrolled = !!e && e.status !== 'cancelled';
    return { enrolled, enrollment: e, staff: canGrade(user, course.id), content: enrolled || canGrade(user, course.id) };
  }

  const getCourse = (id) => db.get('SELECT * FROM tr_courses WHERE id = ? AND deleted_at IS NULL', id);
  const lessons = (cid) => db.all('SELECT * FROM tr_lessons WHERE course_id = ? AND deleted_at IS NULL ORDER BY sort_order, id', cid);
  const quizzes = (cid) => db.all('SELECT * FROM tr_quizzes WHERE course_id = ? AND deleted_at IS NULL ORDER BY sort_order, id', cid);
  const getQuiz = (id) => db.get('SELECT * FROM tr_quizzes WHERE id = ? AND deleted_at IS NULL', id);
  const questions = (qzid, { activeOnly = true } = {}) => db.all(`SELECT * FROM tr_questions WHERE quiz_id = ? AND deleted_at IS NULL ${activeOnly ? 'AND active = 1' : ''} ORDER BY sort_order, id`, qzid);
  const tableExists = (name) => !!db.get(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?`, name);

  // ------------------------------------------------------------------ Câu hỏi
  function optionsOf(q) { return q.type === 'truefalse' ? TF_OPTIONS : parseJ(q.options, []); }
  /** Câu hỏi gửi cho học viên: KHÔNG có đáp án đúng, giải thích, gợi ý chấm. */
  function publicQuestion(q, optOrder) {
    let opts = optionsOf(q);
    if (optOrder && optOrder.length) { const m = new Map(opts.map((o) => [o.id, o])); opts = optOrder.map((id) => m.get(id)).filter(Boolean); }
    return { id: q.id, type: q.type, text: q.text, points: q.points, options: q.type === 'short' ? [] : opts.map((o) => ({ id: o.id, text: o.text })) };
  }
  function normAnswer(q, a) {
    if (q.type === 'short') return a === undefined || a === null ? '' : String(a).slice(0, 4000);
    const ids = new Set(optionsOf(q).map((o) => o.id));
    const arr = (Array.isArray(a) ? a : (a === undefined || a === null || a === '' ? [] : [a])).map(String).filter((x) => ids.has(x));
    return q.type === 'multi' ? [...new Set(arr)] : arr.slice(0, 1);
  }
  function autoScore(q, ans) {
    if (q.type === 'short') return null;
    const correct = new Set(parseJ(q.correct, []).map(String));
    const given = new Set((ans || []).map(String));
    const ok = correct.size > 0 && correct.size === given.size && [...correct].every((x) => given.has(x));
    return ok ? Number(q.points) : 0;
  }

  // ------------------------------------------------------------------ Lượt làm bài
  const getAttempt = (id) => db.get('SELECT * FROM tr_attempts WHERE id = ?', id);
  /** Rút câu hỏi cho một lượt: rút ngẫu nhiên N câu (nếu cấu hình), trộn thứ tự câu và đáp án. */
  function drawQuestions(quiz) {
    let qs = questions(quiz.id);
    if (!qs.length) throw badRequest('Bài kiểm tra chưa có câu hỏi');
    if (quiz.draw_count && quiz.draw_count > 0 && quiz.draw_count < qs.length) qs = shuffle(qs).slice(0, quiz.draw_count);
    else if (quiz.shuffle_questions) qs = shuffle(qs);
    return qs.map((q) => ({ id: q.id, opt: q.type === 'short' || q.type === 'truefalse' ? null : (quiz.shuffle_options ? shuffle(optionsOf(q).map((o) => o.id)) : optionsOf(q).map((o) => o.id)) }));
  }
  /** Chấm lượt làm bài: câu trắc nghiệm chấm tự động; còn câu tự luận thì chờ người chấm. */
  function gradeAttempt(att, quiz) {
    const drawn = parseJ(att.questions, []);
    const answers = parseJ(att.answers, {});
    const manual = parseJ(att.manual_scores, {});
    let auto = 0; let manualPts = 0; let max = 0; let needManual = false;
    for (const d of drawn) {
      const q = db.get('SELECT * FROM tr_questions WHERE id = ?', d.id);
      if (!q) continue;
      max += Number(q.points);
      if (q.type === 'short') {
        if (manual[q.id] === undefined || manual[q.id] === null) needManual = true; else manualPts += Math.min(Number(manual[q.id]) || 0, Number(q.points));
      } else auto += autoScore(q, normAnswer(q, answers[q.id]));
    }
    const points = Math.round((auto + manualPts) * 100) / 100;
    const percent = max > 0 ? Math.round((points / max) * 1000) / 10 : 0;
    const status = needManual ? 'pending_grading' : 'graded';
    return { auto_points: auto, manual_points: manualPts, points, max_points: max, percent: needManual ? null : percent, passed: needManual ? null : (percent >= Number(quiz.pass_percent) ? 1 : 0), status };
  }
  function submitAttempt(att, answersIn, { late = false } = {}) {
    const quiz = getQuiz(att.quiz_id);
    let answers = parseJ(att.answers, {});
    if (answersIn && !late) {
      const drawn = parseJ(att.questions, []);
      answers = {};
      for (const d of drawn) { const q = db.get('SELECT * FROM tr_questions WHERE id = ?', d.id); if (q) answers[q.id] = normAnswer(q, answersIn[q.id]); }
    }
    const g = gradeAttempt({ ...att, answers: JSON.stringify(answers) }, quiz);
    db.update('tr_attempts', att.id, { answers: JSON.stringify(answers), submitted_at: T(), ...g, graded_at: g.status === 'graded' ? T() : null, updated_at: T() });
    if (att.enrollment_id) recompute(att.enrollment_id);
    if (g.status === 'pending_grading') {
      const course = getCourse(quiz.course_id);
      const graders = db.all('SELECT user_id FROM tr_course_graders WHERE course_id = ?', quiz.course_id).map((r) => r.user_id);
      const to = graders.length ? graders : rbac.usersWithPerm(PERM.manage, { exact: true });
      notify.send(to, { type: 'training.grading', title: `Bài kiểm tra cần chấm tự luận: ${quiz.title}`, body: course ? course.title : null, link: `/training/grading/${att.id}`, entity: 'tr_course', entityId: quiz.course_id, actorId: att.user_id });
    }
    return getAttempt(att.id);
  }
  /** Hết thời gian làm bài (cộng 60 giây dung sai): nộp tự động với các câu trả lời đã lưu. */
  function expireIfNeeded(att) {
    if (att && att.status === 'in_progress' && att.deadline_at && new Date(att.deadline_at.replace(' ', 'T')).getTime() + GRACE_MS < Date.now()) {
      return submitAttempt(att, null, { late: true });
    }
    return att;
  }
  function expireAll() {
    const rows = db.all(`SELECT * FROM tr_attempts WHERE status = 'in_progress' AND deadline_at IS NOT NULL AND deadline_at < ?`, now(new Date(Date.now() - GRACE_MS)));
    rows.forEach((a) => { try { submitAttempt(a, null, { late: true }); } catch (e) { console.error('[training] expire', e.message); } });
    return rows.length;
  }

  // ------------------------------------------------------------------ Tiến độ, hoàn thành
  function progressOf(e) {
    const course = getCourse(e.course_id);
    if (!course) return { pct: 0, items: [] };
    const ls = lessons(course.id);
    const done = new Set(db.all('SELECT lesson_id FROM tr_lesson_done WHERE enrollment_id = ?', e.id).map((r) => r.lesson_id));
    const qz = quizzes(course.id);
    const passedQ = new Set(db.all(`SELECT DISTINCT quiz_id FROM tr_attempts WHERE user_id = ? AND passed = 1`, e.user_id).map((r) => r.quiz_id));
    const reqLessons = ls.filter((l) => l.required);
    const lessonPool = reqLessons.length ? reqLessons : (qz.some((q) => q.required) ? [] : ls);
    const items = [
      ...lessonPool.map((l) => ({ kind: 'lesson', id: l.id, done: done.has(l.id) })),
      ...qz.filter((q) => q.required).map((q) => ({ kind: 'quiz', id: q.id, done: passedQ.has(q.id) })),
    ];
    const beforeAck = items.every((i) => i.done);
    if (course.kind === 'policy') items.push({ kind: 'ack', id: 0, done: !!e.ack_at });
    const total = items.length;
    const pct = total ? Math.round((items.filter((i) => i.done).length / total) * 100) : 0;
    const best = db.value(`SELECT MAX(a.percent) FROM tr_attempts a JOIN tr_quizzes q ON q.id = a.quiz_id WHERE q.course_id = ? AND a.user_id = ? AND a.status = 'graded'`, course.id, e.user_id);
    return { pct, items, total, beforeAck, best: best === null || best === undefined ? null : Number(best) };
  }
  function nextCertNo() {
    const y = today().slice(0, 4);
    const prefix = `${cfg().cert_prefix || 'CN'}-${y}-`;
    const last = db.value(`SELECT certificate_no FROM tr_enrollments WHERE certificate_no LIKE ? ORDER BY certificate_no DESC LIMIT 1`, `${prefix}%`);
    const n = last ? (parseInt(String(last).slice(prefix.length), 10) || 0) + 1 : 1;
    return `${prefix}${String(n).padStart(4, '0')}`;
  }
  /** Ghi kết quả vào hồ sơ đào tạo (module Hồ sơ): hàm của module nếu có, nếu không ghi trực tiếp bảng hrm_trainings. */
  function syncHrm(e, by = null) {
    if (!cfg().hrm_sync || e.hrm_record_id || e.status !== 'completed') return null;
    const course = getCourse(e.course_id);
    if (!course) return null;
    const org = settings.get('org.name', 'Ban Quản lý dự án đầu tư xây dựng phường Bình Quới');
    const rec = {
      course: course.title.slice(0, 300), institution: `${org} (đào tạo nội bộ)`.slice(0, 300),
      from_date: String(e.enrolled_at || '').slice(0, 10) || null, to_date: String(e.completed_at || '').slice(0, 10) || null,
      certificate: e.certificate_no ? `Chứng nhận số ${e.certificate_no}` : null,
      note: `Ghi tự động từ module Đào tạo – Bồi dưỡng (khóa #${course.id}${course.hours ? `, ${course.hours} giờ` : ''}${e.best_percent !== null && e.best_percent !== undefined ? `, kết quả ${e.best_percent}%` : ''})`,
    };
    const h = ctx.hrmService;
    let id = null;
    try {
      if (h && typeof h.addTraining === 'function') id = h.addTraining(e.user_id, rec, { by });
      else if (tableExists('hrm_trainings')) id = db.insert('hrm_trainings', { user_id: e.user_id, ...rec, created_by: by, created_at: T(), updated_at: T() });
    } catch (err) { console.error('[training] syncHrm:', err.message); return null; }
    if (id && typeof id === 'object') id = id.id;
    if (id) db.update('tr_enrollments', e.id, { hrm_record_id: Number(id) || null });
    return id;
  }
  /** Tính lại tiến độ; đủ điều kiện thì hoàn thành khóa (cấp số chứng nhận, ghi hồ sơ, thông báo). */
  function recompute(eid) {
    const e = db.get('SELECT * FROM tr_enrollments WHERE id = ?', eid);
    if (!e || e.status === 'cancelled') return e;
    const p = progressOf(e);
    const upd = { progress_pct: p.pct, best_percent: p.best, updated_at: T() };
    let completedNow = false;
    if (e.status === 'active' && p.total > 0 && p.pct >= 100) {
      const course = getCourse(e.course_id);
      Object.assign(upd, { status: 'completed', completed_at: T() });
      if (course && course.certificate) Object.assign(upd, { certificate_no: nextCertNo(), certificate_at: T() });
      completedNow = true;
    }
    db.update('tr_enrollments', e.id, upd);
    if (completedNow) {
      const fresh = db.get('SELECT * FROM tr_enrollments WHERE id = ?', e.id);
      syncHrm(fresh, e.user_id);
      const course = getCourse(e.course_id);
      notify.send([e.user_id], { type: 'training.completed', title: `Bạn đã hoàn thành: ${course.title}`, body: fresh.certificate_no ? `Chứng nhận số ${fresh.certificate_no}` : null, link: `/training/learn/${course.id}`, entity: 'tr_course', entityId: course.id, includeActor: true });
      ctx.events.emit('training.completed', { id: e.id, type: 'tr_enrollment', title: course.title, actor_id: e.user_id, course_id: course.id, user_id: e.user_id });
    }
    return db.get('SELECT * FROM tr_enrollments WHERE id = ?', e.id);
  }

  // ------------------------------------------------------------------ Ghi danh
  function usersFor(mode, ids) {
    const list = (ids || []).map(Number).filter(Number.isInteger);
    if (mode === 'all') return db.all(`SELECT id FROM users WHERE deleted_at IS NULL AND status = 'active' AND username <> 'admin'`).map((r) => r.id);
    if (!list.length) return [];
    const ph = list.map(() => '?').join(',');
    if (mode === 'department') {
      const all = [...rbac.withDescendants(list)];
      return db.all(`SELECT id FROM users WHERE deleted_at IS NULL AND status = 'active' AND username <> 'admin' AND department_id IN (${all.map(() => '?').join(',')})`, ...all).map((r) => r.id);
    }
    if (mode === 'position') return db.all(`SELECT id FROM users WHERE deleted_at IS NULL AND status = 'active' AND username <> 'admin' AND position_id IN (${ph})`, ...list).map((r) => r.id);
    return db.all(`SELECT id FROM users WHERE deleted_at IS NULL AND status = 'active' AND id IN (${ph})`, ...list).map((r) => r.id);
  }
  function enroll(course, userIds, { by, source, dueDate }) {
    const due = dueDate || (course.default_due_days || cfg().default_due_days ? addDaysYmd(today(), Number(course.default_due_days || cfg().default_due_days)) : null);
    const out = { added: 0, reactivated: 0, existing: 0, ids: [] };
    db.tx(() => {
      for (const uid of [...new Set(userIds)]) {
        const e = enrollmentOf(course.id, uid);
        if (e && e.status !== 'cancelled') { out.existing++; continue; }
        if (e) {
          db.update('tr_enrollments', e.id, { status: 'active', source, enrolled_by: by, enrolled_at: T(), due_date: due, cancelled_at: null, cancelled_by: null, reminded_due: null, overdue_notified: null, updated_at: T() });
          out.reactivated++; out.ids.push(uid); recompute(e.id);
        } else {
          const id = db.insert('tr_enrollments', { course_id: course.id, user_id: uid, source, enrolled_by: by, enrolled_at: T(), due_date: due, status: 'active', progress_pct: 0, created_at: T(), updated_at: T() });
          out.added++; out.ids.push(uid); recompute(id);
        }
      }
    });
    return out;
  }

  // ------------------------------------------------------------------ Nhắc hạn
  function runReminders() {
    const c = cfg();
    const td = today();
    const soon = addDaysYmd(td, Number(c.remind_days) || 0);
    let n = 0;
    const rows = db.all(`SELECT e.*, k.title FROM tr_enrollments e JOIN tr_courses k ON k.id = e.course_id AND k.deleted_at IS NULL AND k.status = 'published'
                         JOIN users u ON u.id = e.user_id AND u.status = 'active' AND u.deleted_at IS NULL
                         WHERE e.status = 'active' AND e.due_date IS NOT NULL`);
    for (const e of rows) {
      if (e.due_date < td) {
        if (e.overdue_notified === e.due_date) continue;
        db.update('tr_enrollments', e.id, { overdue_notified: e.due_date });
        const to = [e.user_id];
        if (c.notify_manager_overdue) { const h = rbac.deptHeadOf(e.user_id); if (h) to.push(h); }
        notify.send(to, { type: 'training.overdue', title: `Quá hạn hoàn thành: ${e.title}`, body: `Hạn ${fmtD(e.due_date)}, tiến độ ${e.progress_pct}%`, link: `/training/learn/${e.course_id}`, entity: 'tr_course', entityId: e.course_id });
        n++;
      } else if (e.due_date <= soon && e.reminded_due !== e.due_date) {
        db.update('tr_enrollments', e.id, { reminded_due: e.due_date });
        notify.send([e.user_id], { type: 'training.remind', title: `Sắp đến hạn hoàn thành: ${e.title}`, body: `Hạn ${fmtD(e.due_date)}, tiến độ ${e.progress_pct}%`, link: `/training/learn/${e.course_id}`, entity: 'tr_course', entityId: e.course_id });
        n++;
      }
    }
    return n;
  }

  return {
    PERM, PLAN_STATUS, ITEM_KINDS, ITEM_STATUS, COURSE_KINDS, COURSE_STATUS, LESSON_KINDS, Q_TYPES, ENR_STATUS, TF_OPTIONS, LEGAL_BASIS, CERT_VARS,
    DEFAULT_CFG, DEFAULT_CERT, cfg, certTemplate, canManage, isLeader, isGrader, canGrade, graderCourseIds, enrollmentOf, learnerAccess,
    getCourse, lessons, quizzes, getQuiz, questions, tableExists, optionsOf, publicQuestion, normAnswer, autoScore,
    getAttempt, drawQuestions, gradeAttempt, submitAttempt, expireIfNeeded, expireAll, progressOf, recompute, syncHrm, nextCertNo,
    usersFor, enroll, runReminders, fmtD, parseJ, addDaysYmd,
  };
}

module.exports = { makeService, PERM, COURSE_STATUS };
