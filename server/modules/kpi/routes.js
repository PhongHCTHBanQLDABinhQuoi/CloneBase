'use strict';
/**
 * API module ĐÁNH GIÁ, XẾP LOẠI (KPI) — gắn tại /api/kpi (router đã có requireAuth).
 * Express 5: không dùng regex trong path; route tĩnh khai báo TRƯỚC route /:id; r.param('id') chỉ nhận số.
 */
const C = require('./criteria');
const S = require('./scoring');
const { ah, validate, badRequest, forbidden, notFound, conflict, toInt, sendCsv, now, today } = require('../../core/http');

function buildRoutes(r, ctx) {
  const { db, audit, notify, auth, calendar, files } = ctx;
  const svc = ctx.kpiService;
  const { PERM, STATUS, J } = svc;
  const need = (...p) => auth.requirePerm(...p);
  const rankLabel = (rk) => (rk && C.RANKS[rk] ? C.RANKS[rk].label : '');
  r.param('id', (req, res, next, id) => (/^\d+$/.test(id) ? next() : next('route')));

  // ===================================================================== Danh mục, cấu hình
  r.get('/meta', (req, res) => {
    const forms = {};
    for (const [code, f] of Object.entries(C.FORMS)) forms[code] = f;
    res.json({
      version: C.CURRENT_VERSION, source: C.SOURCE, groups: C.GROUPS, forms, catalog: C.catalogForClient(), ranks: C.RANKS, rankOrder: C.RANK_ORDER,
      rules: C.RULES, statuses: STATUS, steps: svc.STEPS, note1B: C.NOTE_1B_19, authorityNoteDirector: C.AUTHORITY_NOTE_DIRECTOR,
      perms: { manage: svc.can(req.user, PERM.manage), approve: svc.can(req.user, PERM.approve), viewAll: svc.canSeeAll(req.user), record: svc.can(req.user, PERM.record) || svc.isAdmin(req.user), managedDeptIds: req.user.managedDeptIds },
      modules: { tasks: svc.hasModule('tasks'), timeoff: svc.hasModule('timeoff'), meetings: svc.hasModule('meetings'), news: svc.hasModule('news') },
    });
  });

  // ===================================================================== Trang của tôi
  r.get('/home', (req, res) => {
    const me = req.user;
    const mine = db.all(`SELECT e.*, p.name AS period_name, p.kind, p.year, p.month, p.quarter, p.deadline, p.status AS period_status, p.from_date, p.to_date, p.peer_enabled
                         FROM kpi_evaluations e JOIN kpi_periods p ON p.id = e.period_id
                         WHERE e.user_id = ? AND e.deleted_at IS NULL AND p.deleted_at IS NULL ORDER BY p.year DESC, p.month DESC`, me.id);
    const history = mine.map((e) => {
      const period = { id: e.period_id, kind: e.kind, year: e.year, month: e.month, quarter: e.quarter, from_date: e.from_date, to_date: e.to_date, status: e.period_status };
      return {
        id: e.id, period_id: e.period_id, period_name: e.period_name, period_status: e.period_status, deadline: e.deadline, status: e.status,
        form_code: e.form_code, submitted_at: e.submitted_at, approved_at: e.approved_at, returned_at: e.returned_at, return_note: e.return_note,
        appeal_deadline: e.status === 'approved' ? svc.appealDeadline(e.approved_at) : null, ...svc.quickResult(e, period),
      };
    });
    const current = history.find((h) => h.period_status === 'open') || null;
    const quarters = db.all(`SELECT r.*, q.name AS period_name, q.year, q.quarter, q.approved_at FROM kpi_quarter_results r JOIN kpi_periods q ON q.id = r.period_id
                             WHERE r.user_id = ? AND q.deleted_at IS NULL AND q.approved_at IS NOT NULL ORDER BY q.year DESC, q.quarter DESC`, me.id)
      .map((x) => ({ id: x.id, period_name: x.period_name, year: x.year, quarter: x.quarter, average: x.average, rank: x.final_rank, tntt: x.tntt_rate, approved_at: x.approved_at }));
    res.json({ current, history, quarters, inbox: svc.inbox(me) });
  });

  // ===================================================================== Kỳ đánh giá
  r.get('/periods', (req, res) => {
    // Danh sách kỳ kèm số phiếu toàn cơ quan: cùng điều kiện với chi tiết kỳ.
    if (!svc.canSeeAll(req.user) && !(req.user.managedDeptIds || []).length) throw forbidden('Bạn chỉ xem được phiếu đánh giá của mình (trang Đánh giá xếp loại)');
    const rows = db.all(`SELECT p.*, u.full_name AS created_by_name,
        (SELECT COUNT(*) FROM kpi_evaluations e WHERE e.period_id = p.id AND e.deleted_at IS NULL) AS total,
        (SELECT COUNT(*) FROM kpi_evaluations e WHERE e.period_id = p.id AND e.deleted_at IS NULL AND e.status = 'draft') AS n_draft,
        (SELECT COUNT(*) FROM kpi_evaluations e WHERE e.period_id = p.id AND e.deleted_at IS NULL AND e.status IN ('submitted','dept_reviewed','hr_reviewed')) AS n_review,
        (SELECT COUNT(*) FROM kpi_evaluations e WHERE e.period_id = p.id AND e.deleted_at IS NULL AND e.status = 'approved') AS n_approved
      FROM kpi_periods p LEFT JOIN users u ON u.id = p.created_by WHERE p.deleted_at IS NULL
      ORDER BY p.year DESC, COALESCE(p.month, p.quarter * 3) DESC, CASE p.kind WHEN 'quarter' THEN 0 ELSE 1 END`);
    res.json(rows);
  });

  const periodSchema = {
    kind: { type: 'enum', values: ['month', 'quarter'], required: true, label: 'Loại kỳ' },
    year: { type: 'int', min: 2020, max: 2100, required: true, label: 'Năm' },
    month: { type: 'int', min: 1, max: 12, label: 'Tháng' }, quarter: { type: 'int', min: 1, max: 4, label: 'Quý' },
    deadline: { type: 'date', label: 'Hạn nộp' }, peer_enabled: { type: 'bool' }, note: { type: 'string', max: 2000 },
  };
  r.post('/periods', need(PERM.manage), ah(async (req, res) => {
    const d = validate(req.body, periodSchema);
    let range; let quarter;
    if (d.kind === 'month') {
      if (!d.month) throw badRequest('Cần chọn tháng');
      quarter = S.quarterOfMonth(d.month); range = S.monthRange(d.year, d.month);
    } else {
      if (!d.quarter) throw badRequest('Cần chọn quý');
      quarter = d.quarter; range = S.quarterRange(d.year, d.quarter);
    }
    if (svc.findPeriod(d.kind, d.year, d.month, quarter)) throw conflict('Kỳ đánh giá này đã được mở');
    const name = svc.periodName(d.kind, d.year, d.month, quarter);
    const deadline = d.deadline || (d.kind === 'month' ? calendar.addWorkingDays(range.to, 3) : `${d.year}-${S.pad(quarter * 3)}-21`);
    const t = now();
    let created = 0;
    const id = db.tx(() => {
      const pid = db.insert('kpi_periods', {
        kind: d.kind, year: d.year, month: d.kind === 'month' ? d.month : null, quarter, name, from_date: range.from, to_date: range.to,
        deadline, status: 'open', peer_enabled: d.peer_enabled ? 1 : 0, criteria_version: C.CURRENT_VERSION, note: d.note || null,
        created_by: req.user.id, created_at: t, updated_at: t,
      });
      if (d.kind === 'month') {
        const p = svc.getPeriod(pid);
        for (const u of svc.activeUsers()) if (svc.createEvaluation(p, u, req.user.id)) created++;
      }
      return pid;
    });
    if (d.kind === 'month') {
      const evs = db.all('SELECT id, user_id FROM kpi_evaluations WHERE period_id = ? AND deleted_at IS NULL', id);
      for (const e of evs) {
        notify.send([e.user_id], { type: 'kpi.open', title: `Mở kỳ đánh giá, xếp loại ${name}`, body: `Đề nghị tự chấm điểm, lập báo cáo tự đánh giá và nộp phiếu trước ngày ${svc.fmtDate(deadline)}.`,
          link: svc.evLink(e.id), entity: 'kpi_evaluation', entityId: e.id, actorId: req.user.id });
      }
    }
    audit.log(req, 'kpi.period.create', 'kpi_period', id, `Mở kỳ đánh giá ${name} (${created} phiếu)`, { deadline });
    res.json({ id, created });
  }));

  function periodScope(user, p) {
    if (svc.canSeeAll(user)) return { all: true };
    if ((user.managedDeptIds || []).length) return { all: false, deptIds: user.managedDeptIds };
    return null;
  }
  r.get('/periods/:id', (req, res) => {
    const p = svc.getPeriod(toInt(req.params.id));
    if (!p) throw notFound('Không tìm thấy kỳ đánh giá');
    if (p.kind === 'quarter') return res.json({ period: p, redirect: `/kpi/quarter?year=${p.year}&quarter=${p.quarter}` });
    const scope = periodScope(req.user, p);
    if (!scope) throw forbidden('Bạn chỉ xem được phiếu đánh giá của mình (trang Đánh giá xếp loại)');
    let evs = db.all(`SELECT e.*, u.full_name, u.username, u.sort_order, d.name AS department_name, d.sort_order AS dept_sort
                      FROM kpi_evaluations e JOIN users u ON u.id = e.user_id LEFT JOIN departments d ON d.id = e.department_id
                      WHERE e.period_id = ? AND e.deleted_at IS NULL ORDER BY COALESCE(d.sort_order, 99), u.sort_order, u.full_name`, p.id);
    if (!scope.all) evs = evs.filter((e) => scope.deptIds.includes(e.department_id) || svc.deptReviewerIds(e).includes(req.user.id));
    const rows = evs.map((e) => ({
      id: e.id, user_id: e.user_id, full_name: e.full_name, department_id: e.department_id, department_name: e.department_name, title: e.title,
      position_name: e.position_name, form_code: e.form_code, status: e.status, is_director: !!e.is_director, submitted_at: e.submitted_at,
      late: !!(e.submitted_at && p.deadline && e.submitted_at.slice(0, 10) > p.deadline), returned_at: e.returned_at,
      can_approve: e.status === 'hr_reviewed' && p.status === 'open' && svc.canApprove(req.user, e),
      peer_count: db.value('SELECT COUNT(*) FROM kpi_peer_reviews WHERE period_id = ? AND reviewee_id = ? AND submitted_at IS NOT NULL', p.id, e.user_id),
      ...svc.quickResult(e, p),
    }));
    res.json({
      period: p, rows, statuses: STATUS,
      can: { manage: svc.can(req.user, PERM.manage), approve: svc.can(req.user, PERM.approve), viewAll: svc.canSeeAll(req.user) },
    });
  });
  r.put('/periods/:id', need(PERM.manage), ah(async (req, res) => {
    const p = svc.getPeriod(toInt(req.params.id));
    if (!p) throw notFound('Không tìm thấy kỳ đánh giá');
    const d = validate(req.body, { deadline: { type: 'date', label: 'Hạn nộp' }, peer_enabled: { type: 'bool' }, note: { type: 'string', max: 2000 } }, { partial: true });
    db.update('kpi_periods', p.id, { ...d, updated_at: now() });
    audit.log(req, 'kpi.period.update', 'kpi_period', p.id, `Cập nhật kỳ ${p.name}`, d);
    if (d.peer_enabled === 1 && !p.peer_enabled) {
      const ids = db.all('SELECT user_id FROM kpi_evaluations WHERE period_id = ? AND deleted_at IS NULL', p.id).map((x) => x.user_id);
      notify.send(ids, { type: 'kpi.peer', title: `Lấy ý kiến đồng nghiệp ${p.name}`, body: 'Đề nghị đánh giá, góp ý đồng nghiệp cùng phòng theo Mẫu 2A/2B (Quy chế Điều 10, bước 2).', link: `/kpi/peer/${p.id}`, actorId: req.user.id });
    }
    res.json({ ok: true });
  }));
  r.post('/periods/:id/lock', need(PERM.manage), ah(async (req, res) => {
    const p = svc.getPeriod(toInt(req.params.id));
    if (!p) throw notFound();
    if (p.status === 'locked') throw badRequest('Kỳ đánh giá đã khóa');
    db.update('kpi_periods', p.id, { status: 'locked', updated_at: now() });
    audit.log(req, 'kpi.period.lock', 'kpi_period', p.id, `Khóa kỳ ${p.name}`);
    res.json({ ok: true });
  }));
  r.post('/periods/:id/unlock', need(PERM.manage), ah(async (req, res) => {
    const p = svc.getPeriod(toInt(req.params.id));
    if (!p) throw notFound();
    if (p.status === 'open') throw badRequest('Kỳ đánh giá đang mở');
    if (p.kind === 'quarter' && p.approved_at) throw badRequest('Kết quả quý đã được phê duyệt — dùng chức năng thu hồi phê duyệt ở trang Tổng hợp quý');
    db.update('kpi_periods', p.id, { status: 'open', updated_at: now() });
    audit.log(req, 'kpi.period.unlock', 'kpi_period', p.id, `Mở khóa kỳ ${p.name}`);
    res.json({ ok: true });
  }));
  r.post('/periods/:id/sync-users', need(PERM.manage), ah(async (req, res) => {
    const p = svc.getPeriod(toInt(req.params.id));
    if (!p || p.kind !== 'month') throw notFound('Không tìm thấy kỳ đánh giá tháng');
    if (p.status !== 'open') throw badRequest('Kỳ đánh giá đã khóa');
    let created = 0;
    db.tx(() => { for (const u of svc.activeUsers()) if (svc.createEvaluation(p, u, req.user.id)) created++; });
    audit.log(req, 'kpi.period.sync_users', 'kpi_period', p.id, `Bổ sung ${created} phiếu cho kỳ ${p.name}`);
    res.json({ created });
  }));
  r.delete('/periods/:id', need(PERM.manage), ah(async (req, res) => {
    const p = svc.getPeriod(toInt(req.params.id));
    if (!p) throw notFound();
    if (p.kind === 'month' && db.value(`SELECT COUNT(*) FROM kpi_evaluations WHERE period_id = ? AND deleted_at IS NULL AND status <> 'draft'`, p.id)) {
      throw badRequest('Kỳ đã có phiếu được nộp — không thể xóa. Hãy khóa kỳ thay vì xóa.');
    }
    if (p.kind === 'quarter' && p.approved_at) throw badRequest('Kết quả quý đã được phê duyệt — không thể xóa');
    const t = now();
    db.tx(() => {
      db.run('UPDATE kpi_evaluations SET deleted_at = ? WHERE period_id = ? AND deleted_at IS NULL', t, p.id);
      db.update('kpi_periods', p.id, { deleted_at: t });
    });
    audit.log(req, 'kpi.period.delete', 'kpi_period', p.id, `Xóa kỳ ${p.name}`);
    res.json({ ok: true });
  }));
  r.get('/periods/:id/export', (req, res) => {
    const p = svc.getPeriod(toInt(req.params.id));
    if (!p || p.kind !== 'month') throw notFound('Không tìm thấy kỳ đánh giá tháng');
    const scope = periodScope(req.user, p);
    if (!scope) throw forbidden();
    let evs = db.all(`SELECT e.*, u.full_name, d.name AS department_name FROM kpi_evaluations e JOIN users u ON u.id = e.user_id LEFT JOIN departments d ON d.id = e.department_id
                      WHERE e.period_id = ? AND e.deleted_at IS NULL ORDER BY COALESCE(d.sort_order, 99), u.sort_order, u.full_name`, p.id);
    if (!scope.all) evs = evs.filter((e) => scope.deptIds.includes(e.department_id));
    const rows = evs.map((e, i) => ({ stt: i + 1, ...e, q: svc.quickResult(e, p) }));
    sendCsv(res, `ket-qua-danh-gia-${p.name.replace(/[^\w]+/g, '-')}.csv`, [
      { label: 'STT', key: 'stt' }, { label: 'Họ và tên', key: 'full_name' }, { label: 'Chức vụ, chức danh', value: (x) => x.title || x.position_name || '' },
      { label: 'Phòng', key: 'department_name' }, { label: 'Mẫu phiếu', value: (x) => (C.FORMS[x.form_code] || {}).short || x.form_code },
      { label: 'Trạng thái', value: (x) => STATUS[x.status] }, { label: 'Điểm tự chấm (chính thức)', value: (x) => x.q.selfOfficial ?? '' },
      { label: 'Cá nhân tự xếp loại', value: (x) => rankLabel(x.q.selfRank) }, { label: 'Tổng điểm đạt được', value: (x) => x.q.total ?? '' },
      { label: 'Điểm trừ bổ sung', value: (x) => x.q.extra ?? '' }, { label: 'Tổng điểm chính thức', value: (x) => x.q.official ?? '' },
      { label: 'Xếp loại', value: (x) => rankLabel(x.q.rank) }, { label: 'Hạ 01 bậc trong tháng', value: (x) => (x.q.demoted ? 'Có' : '') },
      { label: 'Tỷ lệ TNTT (%)', value: (x) => (x.q.rank ? x.q.tntt : '') }, { label: 'Ngày làm việc thực tế', value: (x) => x.q.actualDays ?? '' },
      { label: 'Ghi chú', value: (x) => (x.q.provisional ? 'Tạm tính — chưa được Giám đốc phê duyệt' : '') + (x.is_director ? ' Thẩm quyền đánh giá: Chủ tịch UBND phường' : '') },
    ], rows);
    audit.log(req, 'kpi.period.export', 'kpi_period', p.id, `Xuất kết quả kỳ ${p.name}`);
  });

  // ===================================================================== Phiếu đánh giá
  function loadEval(req) {
    const ev = svc.getEval(toInt(req.params.id));
    if (!ev) throw notFound('Không tìm thấy phiếu đánh giá');
    if (!svc.canViewEval(req.user, ev)) throw forbidden('Bạn không có quyền xem phiếu đánh giá này');
    const period = svc.getPeriod(ev.period_id);
    if (!period) throw notFound('Kỳ đánh giá đã bị xóa');
    return { ev, period };
  }
  function evPayload(ev) {
    const out = { ...ev };
    for (const k of ['self_scores', 'dept_scores', 'hr_scores', 'final_scores', 'self_notes']) out[k] = J(ev[k]);
    delete out.result_json;
    return out;
  }

  r.get('/evaluations/:id', (req, res) => {
    const { ev, period } = loadEval(req);
    const form = svc.formOf(ev);
    const calc = svc.computeEval(ev, period);
    const actions = svc.actionsFor(req.user, ev, period);
    const suggestions = calc.frozen ? (calc.suggestions || null) : svc.suggestionsFor(ev, period, calc);
    const peer = actions.viewPeer ? svc.peerSummary(ev) : null;
    const appeals = db.all(`SELECT a.*, u.full_name AS user_name, r.full_name AS responder_name FROM kpi_appeals a JOIN users u ON u.id = a.user_id
                            LEFT JOIN users r ON r.id = a.responder_id WHERE a.target_type = 'evaluation' AND a.target_id = ? AND a.deleted_at IS NULL ORDER BY a.id`, ev.id);
    const history = db.all(`SELECT h.*, u.full_name AS user_name FROM kpi_eval_history h LEFT JOIN users u ON u.id = h.user_id WHERE h.evaluation_id = ? ORDER BY h.id DESC`, ev.id);
    res.json({
      evaluation: evPayload(ev), period, form, calc, suggestions, actions, peer, appeals, history,
      user: svc.userInfo(ev.user_id),
      people: { dept_reviewer: svc.nameOf(ev.dept_reviewer_id), hr_reviewer: svc.nameOf(ev.hr_reviewer_id), approver: svc.nameOf(ev.approver_id), returned_by: svc.nameOf(ev.returned_by) },
      deptReviewers: svc.deptReviewerIds(ev).map((id) => ({ id, full_name: svc.nameOf(id) })),
      authorityNote: ev.is_director ? C.AUTHORITY_NOTE_DIRECTOR : null,
      directorName: svc.nameOf(svc.directorId()),
    });
  });

  /** Gộp điểm gửi lên vào cột (giữ giá trị null để xóa điểm đã chấm). */
  function mergeInto(oldJson, scores) { return { ...(J(oldJson) || {}), ...scores }; }
  function saveColumn(req, ev, period, column, body) {
    const a = svc.actionsFor(req.user, ev, period);
    const f = svc.formOf(ev);
    const scores = svc.cleanScores(f, body.scores);
    const upd = { updated_at: now() };
    if (column === 'self') {
      if (!a.editSelf) throw forbidden(period.status !== 'open' ? 'Kỳ đánh giá đã khóa' : 'Chỉ người được đánh giá tự chấm khi phiếu chưa nộp');
      upd.self_scores = JSON.stringify(mergeInto(ev.self_scores, scores));
      if (body.notes !== undefined) upd.self_notes = JSON.stringify(svc.cleanNotes(f, body.notes));
      if (body.report !== undefined) upd.self_report = String(body.report || '').slice(0, 20000);
    } else if (column === 'dept') {
      if (!a.editDept) throw forbidden('Chỉ trưởng phòng (người quản lý trực tiếp) nhận xét khi phiếu đang chờ nhận xét');
      upd.dept_scores = JSON.stringify(mergeInto(ev.dept_scores || ev.self_scores, scores));
      if (body.comment !== undefined) upd.dept_comment = String(body.comment || '').slice(0, 5000);
    } else if (column === 'hr') {
      if (!a.editHr) throw forbidden('Chỉ Phòng HCTH (quyền quản lý đánh giá) rà soát khi phiếu đang chờ tổng hợp');
      upd.hr_scores = JSON.stringify(mergeInto(ev.hr_scores || ev.dept_scores || ev.self_scores, scores));
      if (body.comment !== undefined) upd.hr_comment = String(body.comment || '').slice(0, 5000);
    } else if (column === 'final') {
      if (!a.editFinal) throw forbidden('Chỉ người có thẩm quyền chấm điểm thực tế khi phiếu đang chờ phê duyệt');
      upd.final_scores = JSON.stringify(mergeInto(ev.final_scores || ev.hr_scores || ev.dept_scores || ev.self_scores, scores));
      if (body.comment !== undefined) upd.director_comment = String(body.comment || '').slice(0, 5000);
      if (body.rank_override !== undefined) {
        const ro = body.rank_override || null;
        if (ro && !C.RANKS[ro]) throw badRequest('Xếp loại quyết định không hợp lệ');
        if (ro && !String(body.override_reason || '').trim()) throw badRequest('Cần nêu căn cứ khi quyết định xếp loại khác kết quả tính');
        upd.rank_override = ro; upd.override_reason = ro ? String(body.override_reason).slice(0, 2000) : null;
      }
    } else throw badRequest('Cột điểm không hợp lệ');
    db.update('kpi_evaluations', ev.id, upd);
    return svc.getEval(ev.id);
  }
  function requireComplete(f, scores, who) {
    const miss = f.criteria.filter((c) => scores[c.key] === null || scores[c.key] === undefined || !Number.isFinite(Number(scores[c.key])));
    if (miss.length) throw badRequest(`${who}: còn ${miss.length} tiêu chí chưa chấm điểm (${miss.map((c) => c.no).join(', ')})`);
  }

  r.put('/evaluations/:id/scores', ah(async (req, res) => {
    const { ev, period } = loadEval(req);
    const column = String((req.body || {}).column || '');
    const after = saveColumn(req, ev, period, column, req.body || {});
    audit.log(req, 'kpi.evaluation.save', 'kpi_evaluation', ev.id, `Lưu điểm (${column}) — ${ev.full_name}, ${period.name}`);
    const calc = svc.computeEval(after, period);
    res.json({ ok: true, calc });
  }));

  r.post('/evaluations/:id/submit', ah(async (req, res) => {
    let { ev, period } = loadEval(req);
    const body = req.body || {};
    if (body.scores || body.report !== undefined || body.notes !== undefined) ev = saveColumn(req, ev, period, 'self', body);
    const a = svc.actionsFor(req.user, ev, period);
    if (!a.submit) throw forbidden('Phiếu không ở trạng thái được nộp');
    const f = svc.formOf(ev);
    requireComplete(f, J(ev.self_scores) || {}, 'Tự chấm điểm');
    if (!String(ev.self_report || '').trim()) throw badRequest('Cần lập báo cáo tự đánh giá kết quả công tác trước khi nộp (Quy chế Điều 10, bước 1)');
    const next = svc.needsDeptStep(ev) ? 'submitted' : 'dept_reviewed';
    const t = now();
    const late = period.deadline && today() > period.deadline;
    db.tx(() => {
      db.update('kpi_evaluations', ev.id, { status: next, submitted_at: t, return_note: null, returned_by: null, returned_at: null, returned_from: null, updated_at: t });
      svc.hist(ev.id, req.user.id, 'submit', `nộp phiếu tự đánh giá${late ? ' (sau hạn nộp)' : ''}, chuyển ${next === 'submitted' ? 'trưởng phòng nhận xét' : 'Phòng HCTH tổng hợp'}`);
    });
    const to = next === 'submitted' ? svc.deptReviewerIds(ev) : svc.permUsers(PERM.manage);
    svc.notifyEval(ev, to, `${req.user.full_name} nộp phiếu tự đánh giá ${period.name}`, next === 'submitted' ? 'Đề nghị nhận xét, đề xuất điểm (bước 2)' : 'Đề nghị rà soát, tổng hợp (bước 3)', req.user.id);
    audit.log(req, 'kpi.evaluation.submit', 'kpi_evaluation', ev.id, `Nộp phiếu tự đánh giá ${period.name}`);
    res.json({ ok: true, status: next });
  }));

  r.post('/evaluations/:id/forward', ah(async (req, res) => {
    let { ev, period } = loadEval(req);
    const body = req.body || {};
    const f = svc.formOf(ev);
    const t = now();
    if (ev.status === 'submitted') {
      ev = saveColumn(req, ev, period, 'dept', body);
      const scores = J(ev.dept_scores) || J(ev.self_scores) || {};
      requireComplete(f, scores, 'Trưởng phòng đề xuất điểm');
      if (!String(ev.dept_comment || '').trim()) throw badRequest('Cần ghi nhận xét của trưởng phòng');
      db.tx(() => {
        db.update('kpi_evaluations', ev.id, { status: 'dept_reviewed', dept_scores: JSON.stringify(scores), dept_reviewer_id: req.user.id, dept_reviewed_at: t, return_note: null, returned_at: null, returned_by: null, returned_from: null, updated_at: t });
        svc.hist(ev.id, req.user.id, 'dept_review', 'nhận xét, đề xuất điểm; chuyển Phòng HCTH rà soát, tổng hợp');
      });
      svc.notifyEval(ev, svc.permUsers(PERM.manage).filter((x) => x !== ev.user_id), `Phiếu đánh giá ${ev.full_name} (${period.name}) chờ Phòng HCTH tổng hợp`, `Trưởng phòng ${req.user.full_name} đã nhận xét`, req.user.id);
      audit.log(req, 'kpi.evaluation.dept_review', 'kpi_evaluation', ev.id, `Trưởng phòng nhận xét phiếu ${ev.full_name} — ${period.name}`);
      return res.json({ ok: true, status: 'dept_reviewed' });
    }
    if (ev.status === 'dept_reviewed') {
      ev = saveColumn(req, ev, period, 'hr', body);
      const scores = J(ev.hr_scores) || J(ev.dept_scores) || J(ev.self_scores) || {};
      requireComplete(f, scores, 'Phòng HCTH tổng hợp');
      db.tx(() => {
        db.update('kpi_evaluations', ev.id, { status: 'hr_reviewed', hr_scores: JSON.stringify(scores), hr_reviewer_id: req.user.id, hr_reviewed_at: t, return_note: null, returned_at: null, returned_by: null, returned_from: null, updated_at: t });
        svc.hist(ev.id, req.user.id, 'hr_review', `rà soát, tổng hợp; trình ${ev.is_director ? 'ghi nhận kết quả của Chủ tịch UBND phường' : 'Giám đốc phê duyệt'}`);
      });
      svc.notifyEval(ev, svc.approverIdsFor(ev), `Trình phê duyệt phiếu đánh giá ${ev.full_name} (${period.name})`, 'Phòng HCTH đã rà soát, tổng hợp (bước 3)', req.user.id);
      audit.log(req, 'kpi.evaluation.hr_review', 'kpi_evaluation', ev.id, `HCTH tổng hợp phiếu ${ev.full_name} — ${period.name}`);
      return res.json({ ok: true, status: 'hr_reviewed' });
    }
    throw badRequest('Phiếu không ở bước có thể chuyển tiếp');
  }));

  /** Phê duyệt (bước 4) — chốt điểm, xếp loại, lưu ảnh chụp kết quả. */
  function approveOne(req, ev, period, body = {}) {
    const f = svc.formOf(ev);
    const base = J(ev.final_scores) || J(ev.hr_scores) || J(ev.dept_scores) || J(ev.self_scores) || {};
    const scores = { ...base, ...svc.cleanScores(f, body.scores) };
    requireComplete(f, scores, 'Điểm thực tế');
    let override = ev.rank_override || null; let overrideReason = ev.override_reason || null;
    if (body.rank_override !== undefined) {
      override = body.rank_override || null;
      if (override && !C.RANKS[override]) throw badRequest('Xếp loại quyết định không hợp lệ');
      overrideReason = override ? String(body.override_reason || '').trim() : null;
      if (override && !overrideReason) throw badRequest('Cần nêu căn cứ khi quyết định xếp loại khác kết quả tính');
    }
    const t = now();
    const tmp = { ...ev, status: 'hr_reviewed', result_json: null, final_scores: JSON.stringify(scores), rank_override: override };
    const calc = svc.computeEval(tmp, period);
    const col = calc.columns.final;
    const sug = svc.suggestionsFor(tmp, period, calc);
    const self = calc.columns.self;
    const snapshot = {
      deductions: calc.deductions, flags: calc.flags, columns: calc.columns, latest: 'final', violations: calc.violations,
      suggestions: { workDays: sug.workDays, nonWorkingDays: sug.nonWorkingDays, actualDays: sug.actualDays, stats: sug.stats, items: sug.items, notes: sug.notes },
      approvedAt: t,
    };
    db.tx(() => {
      db.update('kpi_evaluations', ev.id, {
        status: 'approved', final_scores: JSON.stringify(scores),
        director_comment: body.comment !== undefined ? String(body.comment || '').slice(0, 5000) : ev.director_comment,
        rank_override: override, override_reason: overrideReason, approver_id: req.user.id, approved_at: t,
        total_score: col.total, extra_deduction: col.extra, official_score: col.official, base_rank: col.classification.baseRank,
        final_rank: col.classification.rank, demoted: calc.flags.demote ? 1 : 0, tntt_rate: col.classification.tntt,
        self_official: self && self.complete ? self.official : null, self_rank: self && self.classification ? self.classification.rank : null,
        work_days: sug.workDays, actual_days: sug.actualDays, result_json: JSON.stringify(snapshot),
        return_note: null, returned_at: null, returned_by: null, returned_from: null, updated_at: t,
      });
      svc.hist(ev.id, req.user.id, 'approve', `${ev.is_director ? 'ghi nhận kết quả đánh giá của Chủ tịch UBND phường' : 'phê duyệt'}: ${S.fmtNum(col.official)} điểm — ${rankLabel(col.classification.rank)}`);
    });
    const deadline = svc.appealDeadline(t);
    svc.notifyEval(ev, [ev.user_id], `Kết quả đánh giá, xếp loại ${period.name}: ${rankLabel(col.classification.rank)}`,
      `Tổng điểm chính thức ${S.fmtNum(col.official)}. Nếu không đồng ý, bạn được kiến nghị trong 03 ngày làm việc (đến hết ngày ${svc.fmtDate(deadline)}) — Quy chế Điều 10 khoản 3.`, req.user.id);
    audit.log(req, 'kpi.evaluation.approve', 'kpi_evaluation', ev.id, `Phê duyệt phiếu ${ev.full_name} — ${period.name}: ${col.official} điểm, ${col.classification.rank}`,
      { official: col.official, rank: col.classification.rank, override });
    return { official: col.official, rank: col.classification.rank };
  }

  r.post('/evaluations/:id/approve', ah(async (req, res) => {
    let { ev, period } = loadEval(req);
    const a = svc.actionsFor(req.user, ev, period);
    if (!a.approve) throw forbidden(ev.is_director ? 'Phiếu của Giám đốc do Phòng HCTH ghi nhận kết quả theo quyết định của Chủ tịch UBND phường' : 'Chỉ Giám đốc (người có thẩm quyền) phê duyệt phiếu đang chờ phê duyệt');
    ev = svc.getEval(ev.id);
    res.json({ ok: true, ...approveOne(req, ev, period, req.body || {}) });
  }));

  r.post('/bulk-approve', need(PERM.approve, PERM.manage), ah(async (req, res) => {
    const ids = Array.isArray((req.body || {}).ids) ? req.body.ids.map(Number).filter(Number.isInteger) : [];
    if (!ids.length) throw badRequest('Chưa chọn phiếu cần phê duyệt');
    const approved = []; const skipped = [];
    for (const id of ids) {
      const ev = svc.getEval(id);
      if (!ev) { skipped.push({ id, reason: 'Không tìm thấy phiếu' }); continue; }
      const period = svc.getPeriod(ev.period_id);
      const a = period ? svc.actionsFor(req.user, ev, period) : {};
      if (!a.approve) { skipped.push({ id, full_name: ev.full_name, reason: ev.status !== 'hr_reviewed' ? `Phiếu đang ở bước: ${STATUS[ev.status]}` : 'Không có thẩm quyền phê duyệt phiếu này' }); continue; }
      try { approved.push({ id, full_name: ev.full_name, ...approveOne(req, ev, period, {}) }); } catch (e) { skipped.push({ id, full_name: ev.full_name, reason: e.message }); }
    }
    audit.log(req, 'kpi.evaluation.bulk_approve', 'kpi_evaluation', null, `Phê duyệt hàng loạt ${approved.length}/${ids.length} phiếu`, { approved: approved.map((x) => x.id), skipped });
    res.json({ approved, skipped });
  }));

  r.post('/evaluations/:id/return', ah(async (req, res) => {
    const { ev, period } = loadEval(req);
    const a = svc.actionsFor(req.user, ev, period);
    const { to, reason } = validate(req.body, { to: { type: 'enum', values: ['draft', 'submitted', 'dept_reviewed'], required: true, label: 'Bước trả về' }, reason: { type: 'string', required: true, max: 3000, label: 'Lý do trả lại' } });
    if (!a.returnTargets.includes(to)) throw forbidden('Bạn không thể trả phiếu về bước này');
    const t = now();
    db.tx(() => {
      db.update('kpi_evaluations', ev.id, { status: to, return_note: reason, returned_by: req.user.id, returned_at: t, returned_from: ev.status, updated_at: t });
      svc.hist(ev.id, req.user.id, 'return', `trả lại về bước “${STATUS[to]}”: ${reason}`);
    });
    const target = to === 'draft' ? [ev.user_id] : to === 'submitted' ? svc.deptReviewerIds(ev) : svc.permUsers(PERM.manage);
    svc.notifyEval(ev, target, `Phiếu đánh giá ${ev.full_name} (${period.name}) bị trả lại`, `${req.user.full_name}: ${reason}`, req.user.id);
    audit.log(req, 'kpi.evaluation.return', 'kpi_evaluation', ev.id, `Trả lại phiếu ${ev.full_name} về ${to}`, { reason });
    res.json({ ok: true, status: to });
  }));

  r.post('/evaluations/:id/revoke', ah(async (req, res) => {
    const { ev, period } = loadEval(req);
    const a = svc.actionsFor(req.user, ev, period);
    if (!a.revoke) throw forbidden('Chỉ người có thẩm quyền thu hồi phê duyệt khi kỳ còn mở');
    const { reason } = validate(req.body, { reason: { type: 'string', required: true, max: 3000, label: 'Lý do thu hồi' } });
    const t = now();
    db.tx(() => {
      db.update('kpi_evaluations', ev.id, {
        status: 'hr_reviewed', approved_at: null, approver_id: null, total_score: null, extra_deduction: null, official_score: null, base_rank: null,
        final_rank: null, demoted: null, tntt_rate: null, self_official: null, self_rank: null, result_json: null, updated_at: t,
      });
      svc.hist(ev.id, req.user.id, 'revoke', `thu hồi phê duyệt để điều chỉnh: ${reason}`);
    });
    svc.notifyEval(ev, [ev.user_id], `Thu hồi phê duyệt kết quả đánh giá ${period.name}`, reason, req.user.id);
    audit.log(req, 'kpi.evaluation.revoke', 'kpi_evaluation', ev.id, `Thu hồi phê duyệt phiếu ${ev.full_name}`, { reason });
    res.json({ ok: true });
  }));

  r.delete('/evaluations/:id', ah(async (req, res) => {
    const { ev, period } = loadEval(req);
    const a = svc.actionsFor(req.user, ev, period);
    if (!a.remove) throw forbidden('Chỉ Phòng HCTH loại phiếu chưa nộp khỏi kỳ đánh giá đang mở');
    const reason = String((req.body || {}).reason || '').trim();
    db.update('kpi_evaluations', ev.id, { deleted_at: now() });
    audit.log(req, 'kpi.evaluation.delete', 'kpi_evaluation', ev.id, `Loại phiếu ${ev.full_name} khỏi kỳ ${period.name}`, { reason });
    res.json({ ok: true });
  }));

  // ===================================================================== Kiến nghị (Quy chế Điều 10 khoản 3)
  r.post('/evaluations/:id/appeals', ah(async (req, res) => {
    const { ev, period } = loadEval(req);
    const a = svc.actionsFor(req.user, ev, period);
    if (!a.appeal) throw forbidden(ev.user_id !== req.user.id ? 'Chỉ người được đánh giá được kiến nghị' : 'Đã hết thời hạn 03 ngày làm việc kể từ ngày công khai kết quả, hoặc đang có kiến nghị chờ trả lời');
    const { content } = validate(req.body, { content: { type: 'string', required: true, max: 5000, label: 'Nội dung kiến nghị' } });
    const t = now();
    const id = db.insert('kpi_appeals', { target_type: 'evaluation', target_id: ev.id, user_id: req.user.id, content, deadline: a.appealDeadline, status: 'pending', created_at: t, updated_at: t });
    svc.hist(ev.id, req.user.id, 'appeal', `kiến nghị về kết quả đánh giá: ${content.slice(0, 200)}`);
    svc.notifyEval(ev, [...svc.approverIdsFor(ev), ...svc.permUsers(PERM.manage)].filter((x) => x !== req.user.id), `${req.user.full_name} kiến nghị kết quả đánh giá ${period.name}`, content.slice(0, 300), req.user.id);
    audit.log(req, 'kpi.appeal.create', 'kpi_evaluation', ev.id, `Kiến nghị kết quả ${period.name}`);
    res.json({ id });
  }));
  r.post('/appeals/:aid/respond', ah(async (req, res) => {
    const ap = db.get('SELECT * FROM kpi_appeals WHERE id = ? AND deleted_at IS NULL', toInt(req.params.aid));
    if (!ap) throw notFound('Không tìm thấy kiến nghị');
    if (ap.status !== 'pending') throw badRequest('Kiến nghị đã được trả lời');
    if (ap.user_id === req.user.id) throw forbidden('Không tự trả lời kiến nghị của mình');
    let link = '/kpi'; let allowed = false; let ev = null;
    if (ap.target_type === 'evaluation') {
      ev = svc.getEval(ap.target_id);
      allowed = !!ev && svc.canApprove(req.user, ev);
      link = svc.evLink(ap.target_id);
    } else {
      const row = db.get('SELECT r.*, q.year, q.quarter FROM kpi_quarter_results r JOIN kpi_periods q ON q.id = r.period_id WHERE r.id = ?', ap.target_id);
      allowed = !!row && (row.user_id === svc.directorId() ? svc.can(req.user, PERM.manage) : svc.can(req.user, PERM.approve));
      if (row) link = `/kpi/quarter?year=${row.year}&quarter=${row.quarter}`;
    }
    if (!allowed) throw forbidden('Chỉ người có thẩm quyền đánh giá trả lời kiến nghị');
    const d = validate(req.body, { response: { type: 'string', required: true, max: 5000, label: 'Nội dung trả lời' }, result: { type: 'enum', values: ['accepted', 'partial', 'rejected'], required: true, label: 'Kết quả giải quyết' } });
    const t = now();
    db.update('kpi_appeals', ap.id, { status: 'answered', response: d.response, result: d.result, responder_id: req.user.id, responded_at: t, updated_at: t });
    const resultLabel = { accepted: 'Chấp nhận kiến nghị', partial: 'Chấp nhận một phần', rejected: 'Không chấp nhận' }[d.result];
    if (ev) svc.hist(ev.id, req.user.id, 'appeal.respond', `trả lời kiến nghị (${resultLabel}): ${d.response.slice(0, 200)}`);
    notify.send([ap.user_id], { type: 'kpi.appeal', title: `Trả lời kiến nghị: ${resultLabel}`, body: `${d.response.slice(0, 300)} — Nếu vẫn không đồng ý, được kiến nghị lên cấp trên trực tiếp (Quy chế Điều 10 khoản 3).`, link, actorId: req.user.id });
    audit.log(req, 'kpi.appeal.respond', ap.target_type === 'evaluation' ? 'kpi_evaluation' : 'kpi_quarter_result', ap.target_id, `Trả lời kiến nghị #${ap.id}: ${resultLabel}`);
    res.json({ ok: true });
  }));

  // ===================================================================== Sổ theo dõi vi phạm
  const violationSchema = {
    user_id: { type: 'int', required: true, label: 'Người vi phạm' }, date: { type: 'date', required: true, label: 'Ngày vi phạm' },
    code: { type: 'string', required: true, max: 60, label: 'Hành vi vi phạm' }, times: { type: 'int', min: 1, max: 31, label: 'Số lần' },
    points: { type: 'number', min: 0, max: 60, label: 'Mức trừ/lần' }, criterion_key: { type: 'string', max: 60 },
    description: { type: 'string', max: 3000 }, criticism: { type: 'bool' }, reminder: { type: 'bool' }, discipline: { type: 'bool' }, demote: { type: 'bool' },
    excused: { type: 'bool' }, excuse_note: { type: 'string', max: 2000 }, late_minutes: { type: 'int', min: 0, max: 1440 }, late_days: { type: 'int', min: 0, max: 366 },
  };
  function buildViolation(actor, d, existing = null) {
    const uid = d.user_id ?? existing.user_id;
    const date = d.date ?? existing.date;
    const code = d.code ?? existing.code;
    const u = svc.userInfo(uid);
    if (!u) throw badRequest('Không tìm thấy người vi phạm');
    if (!svc.canRecordFor(actor, uid)) throw forbidden('Bạn không có quyền ghi nhận vi phạm cho người này (trưởng phòng chỉ ghi nhận cho phòng mình; không tự ghi nhận của chính mình)');
    if (date > today()) throw badRequest('Ngày vi phạm không được sau ngày hôm nay');
    svc.assertLedgerEditable(uid, date);
    if (existing && (existing.date !== date || existing.user_id !== uid)) svc.assertLedgerEditable(existing.user_id, existing.date);
    const fc = svc.formCodeAt(uid, date);
    const item = C.CATALOG_MAP[code];
    const res = C.resolveViolation(code, fc.form, {
      criterion_key: d.criterion_key !== undefined ? d.criterion_key : (existing ? existing.criterion_key : undefined),
      points: d.points !== undefined ? d.points : (existing && item && (item.min || item.code === 'khac') ? existing.points : undefined),
    }, fc.version);
    if (!res.ok) throw badRequest(res.error);
    const pick = (k, def) => (d[k] !== undefined ? d[k] : (existing ? existing[k] : def));
    const excused = pick('excused', 0) ? 1 : 0;
    const demote = pick('demote', 0) ? 1 : 0;
    const discipline = pick('discipline', item.discipline ? 1 : 0) ? 1 : 0;
    const decideChanged = (excused !== (existing ? existing.excused : 0)) || (demote !== (existing ? existing.demote : 0))
      || (discipline !== (existing ? existing.discipline : (item.discipline ? 1 : 0)));
    if (decideChanged && !svc.canDecideViolation(actor)) throw forbidden('Chỉ Phòng HCTH/Giám đốc ghi nhận quyết định miễn trừ (khách quan, bất khả kháng), hạ 01 bậc hoặc kỷ luật');
    if (item.discipline && !svc.canDecideViolation(actor)) throw forbidden('Chỉ Phòng HCTH/Giám đốc ghi nhận kỷ luật, khởi tố, tạm giữ, tạm giam');
    if (excused && !String(pick('excuse_note', '') || '').trim()) throw badRequest('Cần ghi căn cứ không trừ điểm (nguyên nhân khách quan, bất khả kháng hoặc được người có thẩm quyền chấp thuận)');
    const times = pick('times', 1) || 1;
    return {
      user_id: uid, department_id: u.department_id || null, date, code, criterion_key: res.criterion_key, form_code: fc.form,
      times, points: res.points, total_points: S.round2(res.points * times), description: pick('description', null) || null,
      criticism: pick('criticism', item.criticism ? 1 : 0) ? 1 : 0, reminder: pick('reminder', item.reminder ? 1 : 0) ? 1 : 0,
      discipline, demote, excused, excuse_note: excused ? pick('excuse_note', null) : null,
      late_minutes: pick('late_minutes', null), late_days: pick('late_days', null),
    };
  }
  function notifyViolation(req, v, verb) {
    const item = C.CATALOG_MAP[v.code] || {};
    notify.send([v.user_id], {
      type: 'kpi.violation', title: `${verb} vi phạm ngày ${svc.fmtDate(v.date)}`,
      body: `${item.label || v.code}${v.times > 1 ? ` (${v.times} lần)` : ''}${v.excused ? ' — không trừ điểm' : ` — trừ ${S.fmtNum(v.points)} điểm/lần`}. Liên hệ Phòng HCTH nếu có ý kiến.`,
      link: `/kpi/violations?month=${v.date.slice(0, 7)}&user_id=${v.user_id}`, entity: 'kpi_violation', entityId: v.id, actorId: req.user.id,
    });
  }

  r.get('/violations/catalog', (req, res) => res.json(C.catalogForClient()));
  /** Mẫu phiếu và tiêu chí áp dụng cho một người tại một ngày (để chọn tiêu chí bị trừ khi ghi sổ). */
  r.get('/violations/form-of', need(PERM.record), (req, res) => {
    const uid = toInt(req.query.user_id);
    if (!uid || !svc.userInfo(uid)) throw badRequest('Chưa chọn người vi phạm');
    // Mẫu phiếu (nhóm vị trí việc làm) chỉ trả cho chính mình hoặc người mà người gọi được ghi vi phạm — không lộ của phòng khác.
    if (uid !== req.user.id && !svc.canRecordFor(req.user, uid)) throw forbidden('Bạn không có quyền ghi nhận vi phạm cho người này (trưởng phòng chỉ ghi nhận cho phòng mình; không tự ghi nhận của chính mình)');
    const date = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.date || '')) ? String(req.query.date) : today();
    const fc = svc.formCodeAt(uid, date);
    const f = C.getForm(fc.form, fc.version);
    res.json({
      form_code: fc.form, form_name: f.name, can_record: svc.canRecordFor(req.user, uid),
      criteria: f.criteria.map((c) => ({ key: c.key, no: c.no, group: c.group, label: c.label, max: c.max })),
      codes: C.CATALOG.filter((it) => C.catalogApplies(it, fc.form)).map((it) => it.code),
    });
  });

  r.get('/violations/sync', need(PERM.record), ah(async (req, res) => {
    const month = String(req.query.month || today().slice(0, 7));
    if (!/^\d{4}-\d{2}$/.test(month)) throw badRequest('Tháng không hợp lệ');
    const [y, m] = month.split('-').map(Number);
    const { from, to } = S.monthRange(y, m);
    const dep = toInt(req.query.department_id);
    const users = svc.activeUsers().filter((u) => svc.canRecordFor(req.user, u.id) && (!dep || u.department_id === dep));
    const existing = new Map(db.all(`SELECT id, source_ref, code FROM kpi_violations WHERE deleted_at IS NULL AND source_ref IS NOT NULL`).map((x) => [x.source_ref, x]));
    const items = [];
    const nowStr = now(); const todayStr = today();
    const hasMeetings = svc.hasModule('meetings'); const hasTasks = svc.hasModule('tasks'); const hasAttendance = svc.hasModule('attendance');
    for (const u of users) {
      const fc = svc.formCodeAt(u.id, from).form;
      // Lịch họp: đến muộn ≥ 15 phút / vắng họp / vắng Lễ chào cờ — chỉ trường hợp chưa có lý do
      const mv = svc.call('meetings', 'attendanceViolations', u.id, from, to);
      for (const x of Array.isArray(mv.value) ? mv.value : []) {
        if (x.excused) continue;
        let code = null; let note = '';
        if (x.status === 'absent') code = x.kind === 'flag_ceremony' ? 'tg_vang_chao_co' : 'tg_vang_hop';
        else if (x.status === 'late') {
          if (x.late_minutes !== null && x.late_minutes !== undefined && Number(x.late_minutes) < C.RULES.meetingLateMinutes) continue;
          code = 'tg_hop_muon';
          if (x.late_minutes === null || x.late_minutes === undefined) note = 'Chưa rõ số phút đến muộn — đề nghị kiểm tra (chỉ trừ khi muộn từ 15 phút)';
        }
        if (!code || !C.catalogApplies(C.CATALOG_MAP[code], fc)) continue;
        const ref = `meeting:${x.meeting_id}:${u.id}`;
        if (existing.has(ref)) continue;
        const r0 = C.resolveViolation(code, fc);
        items.push({ source: 'meetings', source_ref: ref, user_id: u.id, full_name: u.full_name, department_name: u.department_name, date: String(x.date).slice(0, 10), code,
          label: C.CATALOG_MAP[code].label, points: r0.ok ? r0.points : null, times: 1, late_minutes: x.late_minutes ?? null,
          description: `${x.kind === 'flag_ceremony' ? 'Lễ chào cờ' : 'Cuộc họp'}: ${x.title || ''}${x.status === 'late' && x.late_minutes ? ` — đến muộn ${x.late_minutes} phút` : ''}`, note });
      }
      // Công việc: trễ hạn theo số ngày làm việc (Hướng dẫn Điều 4.1.b(i)) — chỉ áp dụng Mẫu 1A
      if (hasTasks && !C.isForm1B(fc)) {
        let rows = [];
        try {
          rows = db.all(`SELECT id, title, status, due_date, submitted_at, completed_at FROM tasks WHERE deleted_at IS NULL AND assignee_id = ? AND status <> 'cancelled'
                         AND parent_id IS NULL AND due_date IS NOT NULL AND substr(due_date, 1, 10) BETWEEN ? AND ?`, u.id, from, to);
        } catch (e) { rows = []; }
        for (const tk of rows) {
          const doneAt = tk.submitted_at || tk.completed_at;
          let end = null; let open = false;
          if (doneAt && ['done', 'review'].includes(tk.status)) { if (doneAt <= tk.due_date) continue; end = doneAt.slice(0, 10); } else if (tk.due_date < nowStr) { end = todayStr; open = true; } else continue;
          const dueDay = tk.due_date.slice(0, 10);
          const next = calendar.addWorkingDays(dueDay, 1);
          const days = Math.max(1, end >= next ? calendar.workingDaysBetween(next, end) : 0);
          const code = days <= 3 ? 'kc_tre_han_1_3' : days <= 5 ? 'kc_tre_han_4_5' : 'kc_tre_han_tren5';
          const ref = `task:${tk.id}`;
          const ex = existing.get(ref);
          if (ex && ex.code === code) continue;
          const r0 = C.resolveViolation(code, fc);
          items.push({ source: 'tasks', source_ref: ref, existing_id: ex ? ex.id : null, user_id: u.id, full_name: u.full_name, department_name: u.department_name,
            date: dueDay, code, label: C.CATALOG_MAP[code].label, points: r0.ok ? r0.points : null, times: 1, late_days: days,
            description: `Công việc #${tk.id}: ${tk.title} — trễ ${days} ngày làm việc${open ? ' (đang quá hạn, tính đến hôm nay)' : ''}`,
            note: ex ? `Đã ghi sổ mức “${(C.CATALOG_MAP[ex.code] || {}).label || ex.code}” — xác nhận để cập nhật theo số ngày trễ mới` : (open ? 'Việc chưa hoàn thành — số ngày trễ còn tăng' : '') });
        }
      }
      // Chấm công: đi muộn / về sớm (< 30 phút / ≥ 30 phút — HD Điều 4.1.a(i)); bỏ ngày có đơn nghỉ/công tác hoặc đề xuất chấm công đã duyệt
      const av = hasAttendance ? svc.call('attendance', 'latenessViolations', u.id, from, to) : { value: null };
      for (const x of Array.isArray(av.value) ? av.value : []) {
        if (x.excused || !x.minutes) continue;
        const code = x.over30 ? 'tg_muon_tu30' : 'tg_muon_duoi30';
        if (!C.CATALOG_MAP[code] || !C.catalogApplies(C.CATALOG_MAP[code], fc)) continue;
        const ref = `attendance:${u.id}:${x.date}:${x.kind === 'early' ? 'early' : 'late'}`;
        const ex = existing.get(ref);
        if (ex && ex.code === code) continue;
        const r0 = C.resolveViolation(code, fc);
        items.push({ source: 'attendance', source_ref: ref, existing_id: ex ? ex.id : null, user_id: u.id, full_name: u.full_name, department_name: u.department_name,
          date: x.date, code, label: C.CATALOG_MAP[code].label, points: r0.ok ? r0.points : null, times: 1, late_minutes: x.minutes,
          description: `Chấm công ngày ${svc.fmtDate(x.date)}: ${x.kind === 'early' ? 'về sớm' : 'đi muộn'} ${x.minutes} phút`,
          note: ex ? `Đã ghi sổ mức “${(C.CATALOG_MAP[ex.code] || {}).label || ex.code}” — xác nhận để cập nhật theo số phút mới` : '' });
      }
    }
    items.sort((a, b) => String(a.date).localeCompare(String(b.date)) || String(a.full_name).localeCompare(String(b.full_name), 'vi'));
    res.json({ month, from, to, available: { meetings: hasMeetings, tasks: hasTasks, attendance: hasAttendance }, items });
  }));

  r.post('/violations/confirm', need(PERM.record), ah(async (req, res) => {
    const list = Array.isArray((req.body || {}).items) ? req.body.items : [];
    if (!list.length) throw badRequest('Chưa chọn dòng nào để ghi sổ');
    const created = []; const updated = []; const skipped = [];
    for (const raw of list.slice(0, 500)) {
      try {
        const src = String(raw.source || '');
        if (!['meetings', 'tasks', 'attendance'].includes(src)) throw new Error('Nguồn đề xuất không hợp lệ');
        const ref = String(raw.source_ref || '');
        const refRe = { meetings: '^meeting:\\d+:\\d+$', tasks: '^task:\\d+$', attendance: '^attendance:\\d+:\\d{4}-\\d{2}-\\d{2}:(late|early)$' }[src];
        if (!new RegExp(refRe).test(ref)) throw new Error('Mã nguồn không hợp lệ');
        const d = validate(raw, violationSchema);
        if (src === 'attendance' && (Number(ref.split(':')[1]) !== d.user_id || ref.split(':')[2] !== d.date)) throw new Error('Mã nguồn không khớp người/ngày vi phạm');
        // Lịch họp / công việc: mã nguồn phải thuộc đúng người vi phạm (theo cách /violations/sync sinh mã) — nếu không, bản ghi của người
        // này chiếm mã của người khác và đề xuất thật của người kia bị ẩn khỏi danh sách đồng bộ.
        if (src !== 'attendance') {
          let owner = null;
          if (src === 'meetings') owner = Number(ref.split(':')[2]);
          else { try { owner = db.value('SELECT assignee_id FROM tasks WHERE id = ? AND deleted_at IS NULL', Number(ref.split(':')[1])); } catch (e) { owner = null; } }
          if (!Number.isSafeInteger(owner) || owner !== d.user_id) throw new Error('Mã nguồn không khớp người vi phạm');
        }
        const ex = db.get('SELECT * FROM kpi_violations WHERE source_ref = ? AND deleted_at IS NULL', ref);
        if (ex) {
          if (!raw.existing_id || Number(raw.existing_id) !== ex.id) throw new Error('Đã có trong sổ vi phạm');
          const row = buildViolation(req.user, { code: d.code, late_days: d.late_days, late_minutes: d.late_minutes, description: d.description }, ex);
          db.update('kpi_violations', ex.id, { ...row, updated_at: now() });
          audit.log(req, 'kpi.violation.update', 'kpi_violation', ex.id, `Cập nhật vi phạm từ đồng bộ (${ref})`);
          updated.push(ex.id);
          continue;
        }
        const row = buildViolation(req.user, d);
        const t = now();
        const id = db.insert('kpi_violations', { ...row, source: src, source_ref: ref, created_by: req.user.id, created_at: t, updated_at: t });
        audit.log(req, 'kpi.violation.create', 'kpi_violation', id, `Ghi sổ vi phạm (đồng bộ ${src}): ${svc.nameOf(row.user_id)} — ${row.code}`);
        notifyViolation(req, { ...row, id }, 'Ghi nhận');
        created.push(id);
      } catch (e) { skipped.push({ source_ref: raw.source_ref, reason: e.message }); }
    }
    res.json({ created, updated, skipped });
  }));

  function violationRange(q) {
    if (q.month && /^\d{4}-\d{2}$/.test(String(q.month))) { const [y, m] = String(q.month).split('-').map(Number); return S.monthRange(y, m); }
    const from = /^\d{4}-\d{2}-\d{2}$/.test(String(q.from || '')) ? String(q.from) : `${today().slice(0, 7)}-01`;
    const to = /^\d{4}-\d{2}-\d{2}$/.test(String(q.to || '')) ? String(q.to) : S.monthRange(Number(today().slice(0, 4)), Number(today().slice(5, 7))).to;
    return { from, to };
  }
  /** Tính trừ điểm/căn cứ hạ bậc theo từng người – từng tháng cho các dòng sổ. */
  function ledgerCalc(rows) {
    const groups = new Map();
    for (const v of rows) { const k = `${v.user_id}|${v.date.slice(0, 7)}`; if (!groups.has(k)) groups.set(k, { user_id: v.user_id, month: v.date.slice(0, 7), full_name: v.full_name, department_name: v.department_name }); }
    const per = new Map(); const alerts = [];
    for (const g of groups.values()) {
      const [y, m] = g.month.split('-').map(Number);
      const { from, to } = S.monthRange(y, m);
      const all = svc.violationsFor(g.user_id, from, to);
      const fc = svc.formCodeAt(g.user_id, from);
      const f = C.getForm(fc.form, fc.version);
      const ded = S.applyDeductions(f.criteria, all);
      const flags = S.monthFlags(all);
      for (const p of ded.perViolation) per.set(p.id, { ...p, criterion_no: (f.criteria.find((c) => c.key === p.criterion_key) || {}).no, criterion_label: (f.criteria.find((c) => c.key === p.criterion_key) || {}).label });
      if (flags.demote || ded.extra || flags.criticisms || flags.discipline) {
        alerts.push({ ...g, form_code: fc.form, extra: ded.extra, extraRaw: ded.extraRaw, demote: flags.demote, demoteReasons: flags.demoteReasons, criticisms: flags.criticisms, discipline: flags.discipline,
          late30: flags.late30, unpaid: flags.unpaid, flag: flags.flag });
      }
    }
    return { per, alerts };
  }
  r.get('/violations', (req, res) => {
    const q = req.query;
    const { from, to } = violationRange(q);
    const scope = svc.violationScopeWhere(req.user);
    const where = ['v.deleted_at IS NULL', 'v.date BETWEEN ? AND ?', scope.where]; const params = [from, to, ...scope.params];
    if (q.user_id) { where.push('v.user_id = ?'); params.push(toInt(q.user_id)); }
    if (q.department_id) { where.push('v.department_id = ?'); params.push(toInt(q.department_id)); }
    if (q.code) { where.push('v.code = ?'); params.push(String(q.code)); }
    const rows = db.all(`SELECT v.*, u.full_name, d.name AS department_name, r.full_name AS recorder_name,
        (SELECT COUNT(*) FROM files f WHERE f.entity = 'kpi_violation' AND f.entity_id = v.id AND f.deleted_at IS NULL) AS file_count
      FROM kpi_violations v JOIN users u ON u.id = v.user_id LEFT JOIN departments d ON d.id = v.department_id LEFT JOIN users r ON r.id = v.created_by
      WHERE ${where.join(' AND ')} ORDER BY v.date DESC, v.id DESC LIMIT 2000`, ...params).map(svc.decorateViolation);
    const { per, alerts } = ledgerCalc(rows);
    for (const v of rows) {
      v.calc = per.get(v.id) || null;
      v.can_edit = svc.canRecordFor(req.user, v.user_id);
    }
    res.json({
      from, to, rows, alerts,
      can: { record: svc.can(req.user, PERM.record) || svc.isAdmin(req.user), decide: svc.canDecideViolation(req.user), manage: svc.can(req.user, PERM.manage), seeAll: svc.canSeeAll(req.user) },
    });
  });
  r.get('/violations/export-pl2', ah(async (req, res) => {
    const month = String(req.query.month || today().slice(0, 7));
    if (!/^\d{4}-\d{2}$/.test(month)) throw badRequest('Tháng không hợp lệ');
    if (!svc.canSeeAll(req.user) && !(req.user.managedDeptIds || []).length) throw forbidden();
    const [y, m] = month.split('-').map(Number);
    const { from, to } = S.monthRange(y, m);
    const scope = svc.violationScopeWhere(req.user);
    const rows = db.all(`SELECT v.*, u.full_name, d.name AS department_name FROM kpi_violations v JOIN users u ON u.id = v.user_id LEFT JOIN departments d ON d.id = v.department_id
                         WHERE v.deleted_at IS NULL AND v.date BETWEEN ? AND ? AND ${scope.where} ORDER BY COALESCE(d.sort_order, 99), u.sort_order, u.full_name, v.date, v.id`, from, to, ...scope.params).map(svc.decorateViolation);
    const { per, alerts } = ledgerCalc(rows);
    const totals = new Map(alerts.map((a) => [a.user_id, a.extra]));
    const out = rows.map((v) => ({ ...v, c: per.get(v.id) })).filter((v) => v.c && v.c.extra > 0).map((v, i) => ({ ...v, stt: i + 1 }));
    sendCsv(res, `phu-luc-II-diem-tru-bo-sung-thang-${S.pad(m)}-${y}.csv`, [
      { label: 'STT', key: 'stt' }, { label: 'Họ và tên', key: 'full_name' }, { label: 'Phòng', key: 'department_name' }, { label: 'Tháng', value: () => `${S.pad(m)}/${y}` },
      { label: 'Tiêu chí', value: (v) => `${v.c.criterion_no}. ${v.c.criterion_label || ''}` }, { label: 'Hành vi vi phạm', key: 'label' },
      { label: 'Ngày vi phạm', value: (v) => svc.fmtDate(v.date) }, { label: 'Số lần vi phạm', key: 'times' }, { label: 'Mức điểm trừ/lần', value: (v) => S.fmtNum(v.points) },
      { label: 'Điểm trừ trong khung tiêu chí', value: (v) => S.fmtNum(v.c.applied) }, { label: 'Điểm trừ bổ sung', value: (v) => S.fmtNum(v.c.extra) },
      { label: 'Tổng điểm trừ bổ sung của cá nhân trong tháng (tối đa 10)', value: (v) => S.fmtNum(totals.get(v.user_id)) }, { label: 'Ghi chú', key: 'description' },
    ], out);
    audit.log(req, 'kpi.violation.export_pl2', 'kpi_violation', null, `Xuất Phụ lục II tháng ${month}`);
  }));
  r.post('/violations', need(PERM.record), ah(async (req, res) => {
    const d = validate(req.body, violationSchema);
    const row = buildViolation(req.user, d);
    const t = now();
    const id = db.insert('kpi_violations', { ...row, source: 'manual', source_ref: null, created_by: req.user.id, created_at: t, updated_at: t });
    if (Array.isArray(req.body.file_ids) && req.body.file_ids.length) files.attach(req.user, req.body.file_ids.map(Number), 'kpi_violation', id);
    audit.log(req, 'kpi.violation.create', 'kpi_violation', id, `Ghi sổ vi phạm: ${svc.nameOf(row.user_id)} — ${row.code} (${row.date})`, row);
    notifyViolation(req, { ...row, id }, 'Ghi nhận');
    res.json({ id });
  }));
  r.get('/violations/:id', (req, res) => {
    const v = db.get('SELECT * FROM kpi_violations WHERE id = ? AND deleted_at IS NULL', toInt(req.params.id));
    if (!v || !svc.canViewViolation(req.user, v)) throw notFound('Không tìm thấy vi phạm');
    res.json({ ...svc.decorateViolation(v), full_name: svc.nameOf(v.user_id), can_edit: svc.canRecordFor(req.user, v.user_id) });
  });
  r.put('/violations/:id', need(PERM.record), ah(async (req, res) => {
    const v = db.get('SELECT * FROM kpi_violations WHERE id = ? AND deleted_at IS NULL', toInt(req.params.id));
    if (!v) throw notFound('Không tìm thấy vi phạm');
    const d = validate(req.body, violationSchema, { partial: true });
    const row = buildViolation(req.user, d, v);
    db.update('kpi_violations', v.id, { ...row, updated_at: now() });
    if (Array.isArray(req.body.file_ids) && req.body.file_ids.length) files.attach(req.user, req.body.file_ids.map(Number), 'kpi_violation', v.id);
    audit.log(req, 'kpi.violation.update', 'kpi_violation', v.id, `Sửa vi phạm: ${svc.nameOf(row.user_id)} — ${row.code}`, row);
    if (row.excused !== v.excused || row.times !== v.times || row.code !== v.code) notifyViolation(req, { ...row, id: v.id }, 'Điều chỉnh');
    res.json({ ok: true });
  }));
  r.delete('/violations/:id', need(PERM.record), ah(async (req, res) => {
    const v = db.get('SELECT * FROM kpi_violations WHERE id = ? AND deleted_at IS NULL', toInt(req.params.id));
    if (!v) throw notFound('Không tìm thấy vi phạm');
    if (!svc.canRecordFor(req.user, v.user_id)) throw forbidden('Bạn không có quyền xóa vi phạm này');
    svc.assertLedgerEditable(v.user_id, v.date);
    db.update('kpi_violations', v.id, { deleted_at: now() });
    audit.log(req, 'kpi.violation.delete', 'kpi_violation', v.id, `Xóa vi phạm: ${svc.nameOf(v.user_id)} — ${v.code} (${v.date})`, { reason: (req.body || {}).reason || null });
    res.json({ ok: true });
  }));

  // ===================================================================== Tổng hợp quý (Hướng dẫn Điều 7)
  function yq(src) {
    const t = today();
    const year = toInt(src.year) || Number(t.slice(0, 4));
    const quarter = toInt(src.quarter) || S.quarterOfMonth(Number(t.slice(5, 7)));
    if (quarter < 1 || quarter > 4 || year < 2020 || year > 2100) throw badRequest('Quý/năm không hợp lệ');
    return { year, quarter };
  }
  r.get('/quarter', (req, res) => {
    const { year, quarter } = yq(req.query);
    const data = svc.quarterRows(year, quarter, req.user);
    const qp = data.quarterPeriod;
    const ids = data.rows.filter((x) => x.id).map((x) => x.id);
    const appeals = ids.length ? db.all(`SELECT a.*, u.full_name AS user_name, r.full_name AS responder_name FROM kpi_appeals a JOIN users u ON u.id = a.user_id LEFT JOIN users r ON r.id = a.responder_id
                                         WHERE a.target_type = 'quarter' AND a.deleted_at IS NULL AND a.target_id IN (${ids.map(() => '?').join(',')}) ORDER BY a.id`, ...ids) : [];
    const appealDeadline = qp && qp.approved_at ? svc.appealDeadline(qp.approved_at) : null;
    const me = req.user;
    res.json({
      year, quarter, name: `Quý ${S.ROMAN[quarter]}/${year}`, ...data, appeals, appealDeadline,
      directorId: svc.directorId(),
      can: {
        close: svc.can(me, PERM.manage) && !(qp && qp.approved_at),
        approve: svc.can(me, PERM.approve) && !!(qp && qp.closed_at && !qp.approved_at),
        reopen: !!(qp && qp.closed_at && !qp.approved_at && svc.can(me, PERM.manage)),
        revoke: !!(qp && qp.approved_at && svc.can(me, PERM.approve)),
        appeal: !!(qp && qp.approved_at && appealDeadline && today() <= appealDeadline),
        respond: svc.can(me, PERM.approve) || svc.can(me, PERM.manage),
        export: svc.canSeeAll(me) || (me.managedDeptIds || []).length > 0,
      },
    });
  });
  r.post('/quarter/close', need(PERM.manage), ah(async (req, res) => {
    const { year, quarter } = yq(req.body || {});
    let qp = svc.findPeriod('quarter', year, null, quarter);
    if (qp && qp.approved_at) throw badRequest('Kết quả quý đã được phê duyệt');
    const mps = db.all(`SELECT * FROM kpi_periods WHERE kind = 'month' AND year = ? AND quarter = ? AND deleted_at IS NULL ORDER BY month`, year, quarter);
    if (!mps.length) throw badRequest('Chưa có kỳ đánh giá tháng nào trong quý');
    const t = now();
    const name = svc.periodName('quarter', year, null, quarter);
    const all = svc.quarterRows(year, quarter, { ...req.user, perms: new Set(['*']) });
    const rows = qp && qp.closed_at ? null : all.rows;
    const id = db.tx(() => {
      if (!qp) {
        const range = S.quarterRange(year, quarter);
        const pid = db.insert('kpi_periods', { kind: 'quarter', year, month: null, quarter, name, from_date: range.from, to_date: range.to, deadline: `${year}-${S.pad(quarter * 3)}-21`,
          status: 'open', peer_enabled: 0, criteria_version: C.CURRENT_VERSION, created_by: req.user.id, created_at: t, updated_at: t });
        qp = svc.getPeriod(pid);
      }
      // Tính lại từ kết quả tháng (không dùng ảnh chụp cũ)
      db.run('DELETE FROM kpi_quarter_results WHERE period_id = ?', qp.id);
      db.update('kpi_periods', qp.id, { closed_at: null });
      const live = rows || svc.quarterRows(year, quarter, { ...req.user, perms: new Set(['*']) }).rows;
      for (const x of live) {
        db.insert('kpi_quarter_results', {
          period_id: qp.id, user_id: x.user_id, department_id: x.department_id, position_name: x.position_name, title: x.title, form_code: x.form_code,
          months_json: JSON.stringify(x.months), average: x.average, base_rank: x.baseRank, computed_rank: x.computedRank, rank_override: null, override_reason: null,
          final_rank: x.rank, tntt_rate: x.tntt, criticisms: x.criticisms, discipline: x.discipline ? 1 : 0, demoted: x.demoted ? 1 : 0, actual_days: x.actualDays,
          reasons_json: JSON.stringify(x.reasons || []), notes_json: JSON.stringify(x.notes || []), created_at: t, updated_at: t,
        });
      }
      db.update('kpi_periods', qp.id, { closed_by: req.user.id, closed_at: t, updated_at: t });
      return qp.id;
    });
    const n = db.value('SELECT COUNT(*) FROM kpi_quarter_results WHERE period_id = ?', id);
    const dId = svc.directorId();
    notify.send(dId ? [dId] : svc.permUsers(PERM.approve), { type: 'kpi.quarter', title: `Trình phê duyệt kết quả đánh giá, xếp loại ${name}`, body: `Phòng HCTH đã tổng hợp ${n} người (bình quân 03 tháng).`, link: `/kpi/quarter?year=${year}&quarter=${quarter}`, actorId: req.user.id });
    audit.log(req, 'kpi.quarter.close', 'kpi_period', id, `Chốt tổng hợp ${name} (${n} người)`);
    res.json({ ok: true, period_id: id, count: n });
  }));
  r.post('/quarter/approve', need(PERM.approve), ah(async (req, res) => {
    const { year, quarter } = yq(req.body || {});
    const qp = svc.findPeriod('quarter', year, null, quarter);
    if (!qp || !qp.closed_at) throw badRequest('Phòng HCTH chưa chốt tổng hợp quý');
    if (qp.approved_at) throw badRequest('Kết quả quý đã được phê duyệt');
    const overrides = Array.isArray((req.body || {}).overrides) ? req.body.overrides : [];
    const t = now();
    const dId = svc.directorId();
    db.tx(() => {
      for (const o of overrides) {
        const row = db.get('SELECT * FROM kpi_quarter_results WHERE period_id = ? AND user_id = ?', qp.id, toInt(o.user_id));
        if (!row || !o.rank) continue;
        if (!C.RANKS[o.rank]) throw badRequest('Xếp loại quyết định không hợp lệ');
        if (row.user_id === req.user.id || (row.user_id === dId)) throw badRequest('Kết quả của Giám đốc do Chủ tịch UBND phường quyết định — không điều chỉnh tại đây');
        if (!String(o.reason || '').trim()) throw badRequest('Cần nêu căn cứ khi quyết định xếp loại khác kết quả tính');
        if (S.rankIndex(o.rank) >= S.rankIndex(row.computed_rank)) continue; // chỉ được bằng hoặc thấp hơn
        const reasons = J(row.reasons_json, []); reasons.push(`Giám đốc quyết định xếp loại: ${rankLabel(o.rank)} — ${o.reason}`);
        db.update('kpi_quarter_results', row.id, { rank_override: o.rank, override_reason: String(o.reason).slice(0, 2000), final_rank: o.rank, tntt_rate: S.tnttRate(o.rank), reasons_json: JSON.stringify(reasons), updated_at: t });
      }
      db.update('kpi_periods', qp.id, { approved_by: req.user.id, approved_at: t, status: 'locked', updated_at: t });
    });
    const deadline = svc.appealDeadline(t);
    for (const row of db.all('SELECT user_id, average, final_rank FROM kpi_quarter_results WHERE period_id = ?', qp.id)) {
      notify.send([row.user_id], { type: 'kpi.quarter', title: `Kết quả xếp loại ${qp.name}: ${rankLabel(row.final_rank) || 'chưa xếp loại'}`,
        body: `Điểm bình quân quý ${S.fmtNum(row.average)}. Nếu không đồng ý, được kiến nghị trong 03 ngày làm việc (đến hết ngày ${svc.fmtDate(deadline)}).`,
        link: `/kpi/quarter?year=${year}&quarter=${quarter}`, actorId: req.user.id });
    }
    audit.log(req, 'kpi.quarter.approve', 'kpi_period', qp.id, `Phê duyệt kết quả ${qp.name}`, { overrides });
    res.json({ ok: true });
  }));
  r.post('/quarter/reopen', ah(async (req, res) => {
    const { year, quarter } = yq(req.body || {});
    const qp = svc.findPeriod('quarter', year, null, quarter);
    if (!qp || !qp.closed_at) throw badRequest('Quý chưa được chốt');
    const reason = String((req.body || {}).reason || '').trim();
    if (!reason) throw badRequest('Cần nêu lý do');
    const t = now();
    if (qp.approved_at) {
      if (!svc.can(req.user, PERM.approve)) throw forbidden('Chỉ Giám đốc thu hồi phê duyệt kết quả quý');
      db.update('kpi_periods', qp.id, { approved_at: null, approved_by: null, status: 'open', updated_at: t });
      audit.log(req, 'kpi.quarter.revoke', 'kpi_period', qp.id, `Thu hồi phê duyệt ${qp.name}`, { reason });
    } else {
      if (!svc.can(req.user, PERM.manage)) throw forbidden();
      db.tx(() => { db.run('DELETE FROM kpi_quarter_results WHERE period_id = ?', qp.id); db.update('kpi_periods', qp.id, { closed_at: null, closed_by: null, updated_at: t }); });
      audit.log(req, 'kpi.quarter.reopen', 'kpi_period', qp.id, `Mở lại tổng hợp ${qp.name}`, { reason });
    }
    res.json({ ok: true });
  }));
  r.get('/quarter/export', (req, res) => {
    const { year, quarter } = yq(req.query);
    if (!svc.canSeeAll(req.user) && !(req.user.managedDeptIds || []).length) throw forbidden();
    const data = svc.quarterRows(year, quarter, req.user);
    const [m1, m2, m3] = data.months;
    const mScore = (x, m) => { const it = (x.months || []).find((k) => k.month === m); return it && it.score !== null && it.score !== undefined ? S.fmtNum(it.score) : ''; };
    const rows = data.rows.map((x, i) => ({ ...x, stt: i + 1 }));
    const qp = data.quarterPeriod;
    sendCsv(res, `phu-luc-I-tong-hop-ket-qua-quy-${quarter}-${year}.csv`, [
      { label: 'STT', key: 'stt' }, { label: 'Họ và tên', key: 'full_name' }, { label: 'Chức vụ, chức danh', value: (x) => x.title || x.position_name || '' },
      { label: 'Phòng', key: 'department_name' }, { label: 'Mẫu phiếu', value: (x) => ((C.FORMS[x.form_code] || {}).mau ? `Mẫu ${C.FORMS[x.form_code].mau}` : '') },
      { label: `Điểm tháng ${m1}`, value: (x) => mScore(x, m1) }, { label: `Điểm tháng ${m2}`, value: (x) => mScore(x, m2) }, { label: `Điểm tháng ${m3}`, value: (x) => mScore(x, m3) },
      { label: 'Điểm bình quân quý', value: (x) => (x.average === null ? '' : S.fmtNum(x.average)) }, { label: 'Xếp loại theo điểm', value: (x) => rankLabel(x.baseRank) },
      { label: 'Căn cứ điều chỉnh', value: (x) => (x.reasons || []).join('; ') }, { label: 'Xếp loại chất lượng quý', value: (x) => rankLabel(x.rank) },
      { label: 'Mức chi TNTT (%)', value: (x) => (x.rank ? x.tntt : '') }, { label: 'Số ngày làm việc thực tế', value: (x) => (x.actualDays ? S.fmtNum(x.actualDays) : '') },
      { label: 'Ghi chú', value: (x) => [...(x.notes || []), x.user_id === svc.directorId() ? 'Thẩm quyền đánh giá: Chủ tịch UBND phường (Quy chế Điều 5)' : '', qp && qp.approved_at ? '' : 'Chưa được Giám đốc phê duyệt'].filter(Boolean).join('; ') },
    ], rows);
    audit.log(req, 'kpi.quarter.export', 'kpi_period', qp ? qp.id : null, `Xuất Phụ lục I Quý ${quarter}/${year}${qp && qp.approved_at ? '' : ' (chưa phê duyệt)'}`);
  });
  r.post('/quarter/results/:rid/appeals', ah(async (req, res) => {
    const row = db.get('SELECT r.*, q.approved_at, q.name, q.year, q.quarter FROM kpi_quarter_results r JOIN kpi_periods q ON q.id = r.period_id WHERE r.id = ? AND q.deleted_at IS NULL', toInt(req.params.rid));
    if (!row) throw notFound('Không tìm thấy kết quả quý');
    if (row.user_id !== req.user.id) throw forbidden('Chỉ người được đánh giá được kiến nghị');
    if (!row.approved_at) throw badRequest('Kết quả quý chưa được công khai');
    const deadline = svc.appealDeadline(row.approved_at);
    if (today() > deadline) throw badRequest(`Đã hết thời hạn kiến nghị (03 ngày làm việc, đến hết ngày ${svc.fmtDate(deadline)})`);
    if (db.get(`SELECT 1 FROM kpi_appeals WHERE target_type = 'quarter' AND target_id = ? AND status = 'pending' AND deleted_at IS NULL`, row.id)) throw badRequest('Đang có kiến nghị chờ trả lời');
    const { content } = validate(req.body, { content: { type: 'string', required: true, max: 5000, label: 'Nội dung kiến nghị' } });
    const t = now();
    const id = db.insert('kpi_appeals', { target_type: 'quarter', target_id: row.id, user_id: req.user.id, content, deadline, status: 'pending', created_at: t, updated_at: t });
    const to = row.user_id === svc.directorId() ? svc.permUsers(PERM.manage) : [svc.directorId(), ...svc.permUsers(PERM.manage)];
    notify.send(to.filter((x) => x && x !== req.user.id), { type: 'kpi.appeal', title: `${req.user.full_name} kiến nghị kết quả ${row.name}`, body: content.slice(0, 300), link: `/kpi/quarter?year=${row.year}&quarter=${row.quarter}`, actorId: req.user.id });
    audit.log(req, 'kpi.appeal.create', 'kpi_quarter_result', row.id, `Kiến nghị kết quả ${row.name}`);
    res.json({ id });
  }));

  // ===================================================================== Đánh giá đồng nghiệp (Mẫu 2A/2B)
  r.get('/peer/:periodId', (req, res) => {
    const p = svc.getPeriod(toInt(req.params.periodId));
    if (!p || p.kind !== 'month') throw notFound('Không tìm thấy kỳ đánh giá');
    const targets = svc.peerTargets(req.user, p).map((e) => {
      const f = C.getForm(e.form_code, e.criteria_version);
      const mine = db.get('SELECT * FROM kpi_peer_reviews WHERE period_id = ? AND reviewer_id = ? AND reviewee_id = ?', p.id, req.user.id, e.user_id);
      return {
        user_id: e.user_id, full_name: e.full_name, title: e.title, department_name: e.department_name, form_code: e.form_code, peerMau: f.peerMau,
        criteria: f.criteria.filter((c) => c.group !== 'III'), maxTotal: f.groupMax.I + f.groupMax.II, warning: f.warning || null,
        review: mine ? { scores: J(mine.scores, {}), comment: mine.comment, total: mine.total, submitted_at: mine.submitted_at } : null,
      };
    });
    res.json({ period: p, enabled: !!p.peer_enabled, open: p.status === 'open', targets });
  });
  r.put('/peer/:periodId/:revieweeId', ah(async (req, res) => {
    const p = svc.getPeriod(toInt(req.params.periodId));
    if (!p || p.kind !== 'month') throw notFound('Không tìm thấy kỳ đánh giá');
    if (!p.peer_enabled) throw badRequest('Kỳ này không lấy ý kiến đồng nghiệp');
    if (p.status !== 'open') throw badRequest('Kỳ đánh giá đã khóa');
    const rid = toInt(req.params.revieweeId);
    const target = svc.peerTargets(req.user, p).find((e) => e.user_id === rid);
    if (!target) throw forbidden('Chỉ đánh giá đồng nghiệp có mối liên hệ trực tiếp làm việc chung trong phòng (Quy chế Điều 10, bước 2)');
    const f = C.getForm(target.form_code, target.criteria_version);
    const scores = svc.cleanScores(f, (req.body || {}).scores, { groups: ['I', 'II'] });
    const crit = f.criteria.filter((c) => c.group !== 'III');
    const miss = crit.filter((c) => scores[c.key] === null || scores[c.key] === undefined);
    if (miss.length) throw badRequest(`Còn ${miss.length} tiêu chí chưa chấm (${miss.map((c) => c.no).join(', ')})`);
    const total = S.round2(crit.reduce((a, c) => a + Number(scores[c.key]), 0));
    const comment = String((req.body || {}).comment || '').trim().slice(0, 4000) || null;
    const t = now();
    const ex = db.get('SELECT id FROM kpi_peer_reviews WHERE period_id = ? AND reviewer_id = ? AND reviewee_id = ?', p.id, req.user.id, rid);
    if (ex) db.update('kpi_peer_reviews', ex.id, { scores: JSON.stringify(scores), total, comment, submitted_at: t, updated_at: t });
    else db.insert('kpi_peer_reviews', { period_id: p.id, reviewer_id: req.user.id, reviewee_id: rid, scores: JSON.stringify(scores), total, comment, submitted_at: t, created_at: t, updated_at: t });
    audit.log(req, 'kpi.peer.save', 'kpi_period', p.id, `Đánh giá đồng nghiệp ${target.full_name} — ${p.name}`);
    res.json({ ok: true, total });
  }));

  // ===================================================================== Nhắc việc (chạy thủ công để kiểm tra)
  r.post('/reminders/run', need(PERM.manage), ah(async (req, res) => {
    const d = /^\d{4}-\d{2}-\d{2}$/.test(String((req.body || {}).date || '')) ? String(req.body.date) : today();
    const sent = svc.runReminders(d);
    audit.log(req, 'kpi.reminders.run', 'kpi_period', null, `Chạy nhắc việc đánh giá ngày ${d}`, sent);
    res.json({ date: d, ...sent });
  }));
}

module.exports = { buildRoutes };
