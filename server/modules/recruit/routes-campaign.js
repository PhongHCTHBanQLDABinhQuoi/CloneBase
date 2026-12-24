'use strict';
/**
 * API TUYỂN DỤNG (phần 2): đợt tuyển dụng (vị trí, chỉ tiêu, điều kiện, thời hạn nhận hồ sơ), hội đồng, các vòng và
 * tiêu chí chấm, ứng viên (nhập Excel, phát hiện trùng, chuyển vòng, loại kèm lý do), lịch kiểm tra – phỏng vấn,
 * thư mời, phiếu chấm, tổng hợp điểm, xác định trúng tuyển, thông báo kết quả, chuyển người trúng tuyển.
 *
 * Dữ liệu ứng viên là dữ liệu cá nhân (Nghị định 13/2023/NĐ-CP): chỉ người có quyền recruit.manage và thành viên hội đồng
 * của đúng đợt đó xem được; thành viên hội đồng không thấy thông tin liên hệ (điện thoại, email, địa chỉ).
 */
const { ah, validate, badRequest, forbidden, notFound, conflict, toInt, sendCsv, now, today } = require('../../core/http');

function buildCampaignRoutes(r, ctx, svc) {
  const { db, audit, notify, rbac, auth } = ctx;
  const T = () => now();
  const METHOD_KEYS = Object.keys(svc.METHODS);
  const LOCKED = ['announced', 'closed', 'cancelled'];
  const SCORING_OPEN = ['open', 'in_progress'];

  const loadCampaign = (req, id = req.params.id) => {
    const c = svc.getCampaign(toInt(id));
    if (!c) throw notFound('Không tìm thấy đợt tuyển dụng');
    const a = svc.access(req.user, c);
    if (!a.view) throw notFound('Không tìm thấy đợt tuyển dụng');
    return { c, a };
  };
  const needConfig = (a) => { if (!a.config) throw forbidden('Chỉ người có quyền quản lý tuyển dụng được thực hiện'); };
  const needCand = (a) => { if (!a.candidates) throw forbidden('Chỉ người có quyền tuyển dụng và thành viên hội đồng của đợt được xem hồ sơ ứng viên'); };
  const needManageCand = (a) => { if (!a.manageCandidates) throw forbidden('Chỉ người có quyền quản lý tuyển dụng được cập nhật hồ sơ ứng viên'); };
  const notLocked = (c) => { if (LOCKED.includes(c.status)) throw badRequest(`Đợt tuyển dụng ${svc.CAMPAIGN_STATUS[c.status].toLowerCase()}, không thay đổi được`); };
  const loadCandidate = (req, id = req.params.cid) => {
    const x = svc.getCandidate(toInt(id));
    if (!x) throw notFound('Không tìm thấy ứng viên');
    const { c, a } = loadCampaign(req, x.campaign_id);
    needCand(a);
    return { x, c, a };
  };
  const posLabel = (id) => (id ? (db.get('SELECT position_name FROM rc_campaign_positions WHERE id = ?', id) || {}).position_name : null);

  // ------------------------------------------------------------------ ĐỢT TUYỂN DỤNG
  r.get('/campaigns', (req, res) => {
    const u = req.user;
    const where = ['k.deleted_at IS NULL']; const params = [];
    if (!svc.canView(u)) {
      const ids = svc.councilCampaignIds(u.id);
      if (!ids.length) return res.json([]);
      where.push(`k.id IN (${ids.map(() => '?').join(',')})`); params.push(...ids);
    }
    const y = toInt(req.query.year);
    if (y) { where.push('k.year = ?'); params.push(y); }
    if (svc.CAMPAIGN_STATUS[req.query.status]) { where.push('k.status = ?'); params.push(req.query.status); }
    if (req.query.q) { where.push('(k.title LIKE ? OR k.code LIKE ?)'); params.push(`%${req.query.q}%`, `%${req.query.q}%`); }
    const rows = db.all(`SELECT k.*, p.title AS plan_title,
        (SELECT COUNT(*) FROM rc_campaign_positions x WHERE x.campaign_id = k.id AND x.deleted_at IS NULL) AS position_count,
        (SELECT COALESCE(SUM(quota),0) FROM rc_campaign_positions x WHERE x.campaign_id = k.id AND x.deleted_at IS NULL) AS quota,
        (SELECT COUNT(*) FROM rc_candidates x WHERE x.campaign_id = k.id AND x.deleted_at IS NULL) AS candidate_count,
        (SELECT COUNT(*) FROM rc_candidates x WHERE x.campaign_id = k.id AND x.deleted_at IS NULL AND x.result = 'passed') AS passed_count,
        (SELECT role FROM rc_council c WHERE c.campaign_id = k.id AND c.user_id = ?) AS my_role
      FROM rc_campaigns k LEFT JOIN rc_plans p ON p.id = k.plan_id WHERE ${where.join(' AND ')} ORDER BY k.year DESC, k.id DESC LIMIT 500`, u.id, ...params);
    res.json(rows);
  });
  const campSchema = {
    title: { type: 'string', required: true, max: 300, label: 'Tên đợt' }, code: { type: 'string', max: 40, label: 'Số hiệu' },
    year: { type: 'int', required: true, min: 2000, max: 2100, label: 'Năm' }, plan_id: { type: 'int', label: 'Kế hoạch' },
    method: { type: 'enum', values: METHOD_KEYS, required: true, label: 'Hình thức' },
    conditions: { type: 'string', max: 10000, label: 'Điều kiện, tiêu chuẩn' }, description: { type: 'string', max: 10000 },
    notice_date: { type: 'date', label: 'Ngày thông báo' }, apply_from: { type: 'date', label: 'Nhận hồ sơ từ ngày' }, apply_to: { type: 'date', label: 'Nhận hồ sơ đến ngày' },
    apply_place: { type: 'string', max: 500 }, contact: { type: 'string', max: 500 }, legal_basis: { type: 'string', max: 3000 },
  };
  const checkDates = (d) => { if (d.apply_from && d.apply_to && d.apply_to < d.apply_from) throw badRequest('Ngày kết thúc nhận hồ sơ phải sau ngày bắt đầu'); };
  function insertRounds(cid, list) {
    list.forEach((rd, i) => {
      const rid = db.insert('rc_rounds', {
        campaign_id: cid, seq: i + 1, name: rd.name, kind: rd.kind, scoring: rd.scoring, max_score: rd.max_score, pass_score: rd.pass_score,
        is_final: rd.is_final ? 1 : 0, description: rd.description || null, created_at: T(), updated_at: T(),
      });
      (rd.criteria || []).forEach((c, j) => db.insert('rc_criteria', { round_id: rid, name: c.name, max_score: c.max_score, description: c.description || null, sort_order: j, created_at: T() }));
    });
  }
  r.post('/campaigns', ah(async (req, res) => {
    if (!svc.canAdmin(req.user)) throw forbidden('Chỉ người có quyền quản lý tuyển dụng được lập đợt tuyển dụng');
    const d = validate(req.body, campSchema);
    checkDates(d);
    if (d.plan_id) {
      const p = svc.getPlan(d.plan_id);
      if (!p) throw badRequest('Kế hoạch không tồn tại');
      if (p.status !== 'approved') throw badRequest('Chỉ lập đợt tuyển dụng từ kế hoạch đã được duyệt');
    }
    const itemIds = Array.isArray(req.body.plan_item_ids) ? req.body.plan_item_ids.map(Number).filter(Number.isInteger) : [];
    const id = db.tx(() => {
      const cid = db.insert('rc_campaigns', { ...d, status: 'draft', legal_basis: d.legal_basis || svc.LEGAL_BASIS, created_by: req.user.id, created_at: T(), updated_at: T() });
      if (!d.code) db.update('rc_campaigns', cid, { code: `TD-${d.year}-${String(cid).padStart(3, '0')}` });
      if (d.plan_id && itemIds.length) {
        const items = db.all(`SELECT * FROM rc_plan_items WHERE plan_id = ? AND deleted_at IS NULL AND id IN (${itemIds.map(() => '?').join(',')})`, d.plan_id, ...itemIds);
        items.forEach((it, i) => db.insert('rc_campaign_positions', {
          campaign_id: cid, position_ref: it.position_ref, position_name: it.position_name, department_id: it.department_id, quota: it.quantity,
          requirements: it.requirements, plan_item_id: it.id, request_id: it.request_id, sort_order: i, created_at: T(), updated_at: T(),
        }));
      }
      if (req.body.default_rounds !== false) insertRounds(cid, svc.defaultRounds(d.method));
      svc.hist(cid, null, req.user.id, 'create', `lập đợt tuyển dụng “${d.title}”`);
      return cid;
    });
    audit.log(req, 'recruit.campaign.create', 'rc_campaign', id, `Lập đợt tuyển dụng: ${d.title}`);
    res.json({ id });
  }));
  r.get('/campaigns/:id', (req, res) => {
    const { c, a } = loadCampaign(req);
    const rs = svc.rounds(c.id).map((rd) => ({ ...rd, criteria: svc.criteria(rd.id) }));
    const counts = a.candidates ? db.all(`SELECT status, round_seq, result, COUNT(*) AS n FROM rc_candidates WHERE campaign_id = ? AND deleted_at IS NULL GROUP BY status, round_seq, result`, c.id) : [];
    const warnings = [];
    const cfg = svc.cfg();
    if (c.apply_from && c.apply_to) {
      const days = Math.round((new Date(`${c.apply_to}T00:00:00`) - new Date(`${c.apply_from}T00:00:00`)) / 86400000) + 1;
      if (cfg.apply_min_days && days < cfg.apply_min_days) warnings.push(`Thời hạn nhận phiếu đăng ký dự tuyển ${days} ngày, ngắn hơn mức tối thiểu cấu hình ${cfg.apply_min_days} ngày`);
    }
    const council = svc.council(c.id);
    if (!council.some((m) => m.role === 'chair')) warnings.push('Hội đồng chưa có Chủ tịch');
    if (!council.some((m) => m.role === 'secretary')) warnings.push('Hội đồng chưa có thư ký');
    const fr = rs.find((x) => x.is_final) || rs[rs.length - 1];
    if (!rs.length) warnings.push('Chưa cấu hình vòng xét chọn');
    for (const rd of rs) {
      if (rd.scoring === 'sheet') {
        const sum = rd.criteria.reduce((s, x) => s + Number(x.max_score), 0);
        if (!rd.criteria.length) warnings.push(`${rd.name}: chưa có tiêu chí chấm`);
        else if (Math.abs(sum - Number(rd.max_score)) > 0.001) warnings.push(`${rd.name}: tổng điểm tiêu chí ${sum} khác thang điểm ${rd.max_score}`);
      }
    }
    const u = (id) => (id ? (db.get('SELECT full_name FROM users WHERE id = ?', id) || {}).full_name : null);
    res.json({
      ...c, method_label: svc.METHODS[c.method], status_label: svc.CAMPAIGN_STATUS[c.status], plan_title: c.plan_id ? (svc.getPlan(c.plan_id) || {}).title : null,
      created_by_name: u(c.created_by), finalized_by_name: u(c.finalized_by), announced_by_name: u(c.announced_by),
      positions: svc.positionsOf(c.id), council, rounds: rs, final_round_id: fr ? fr.id : null, counts, warnings,
      access: a, my_role: a.role,
      history: db.all(`SELECT h.*, u.full_name AS user_name FROM rc_history h LEFT JOIN users u ON u.id = h.user_id WHERE h.campaign_id = ? AND h.candidate_id IS NULL ORDER BY h.id DESC LIMIT 100`, c.id),
    });
  });
  r.put('/campaigns/:id', ah(async (req, res) => {
    const { c, a } = loadCampaign(req);
    needConfig(a); notLocked(c);
    const d = validate(req.body, campSchema, { partial: true });
    checkDates({ ...c, ...d });
    if (d.method && d.method !== c.method && db.value('SELECT COUNT(*) FROM rc_candidates WHERE campaign_id = ? AND deleted_at IS NULL', c.id)) throw badRequest('Đợt đã có ứng viên, không đổi được hình thức tuyển dụng');
    if (d.plan_id && d.plan_id !== c.plan_id) { const p = svc.getPlan(d.plan_id); if (!p || p.status !== 'approved') throw badRequest('Chỉ gắn kế hoạch đã được duyệt'); }
    db.update('rc_campaigns', c.id, { ...d, updated_at: T() });
    audit.log(req, 'recruit.campaign.update', 'rc_campaign', c.id, `Sửa đợt tuyển dụng: ${c.title}`);
    res.json({ ok: true });
  }));
  r.delete('/campaigns/:id', ah(async (req, res) => {
    const { c, a } = loadCampaign(req);
    needConfig(a);
    if (c.status !== 'draft') throw badRequest('Chỉ xóa được đợt đang chuẩn bị; đợt đã triển khai thì dùng “Hủy đợt”');
    if (db.value('SELECT COUNT(*) FROM rc_candidates WHERE campaign_id = ? AND deleted_at IS NULL', c.id)) throw badRequest('Đợt đã có ứng viên, không xóa được');
    db.update('rc_campaigns', c.id, { deleted_at: T() });
    audit.log(req, 'recruit.campaign.delete', 'rc_campaign', c.id, `Xóa đợt tuyển dụng: ${c.title}`);
    res.json({ ok: true });
  }));
  const TRANSITIONS = {
    open: ['draft', 'in_progress'], in_progress: ['open', 'finalized'], draft: ['open'], closed: ['announced'],
    cancelled: ['draft', 'open', 'in_progress', 'finalized'],
  };
  r.post('/campaigns/:id/status', ah(async (req, res) => {
    const { c, a } = loadCampaign(req);
    needConfig(a);
    const d = validate(req.body, { status: { type: 'enum', values: Object.keys(TRANSITIONS), required: true, label: 'Trạng thái' }, reason: { type: 'string', max: 2000 } });
    if (!TRANSITIONS[d.status].includes(c.status)) throw badRequest(`Không chuyển được từ “${svc.CAMPAIGN_STATUS[c.status]}” sang “${svc.CAMPAIGN_STATUS[d.status]}”`);
    if (d.status === 'cancelled' && !d.reason) throw badRequest('Nhập lý do hủy đợt');
    if (d.status === 'open' && c.status === 'draft') {
      if (!svc.positionsOf(c.id).length) throw badRequest('Đợt chưa có vị trí tuyển dụng');
      if (!svc.rounds(c.id).length) throw badRequest('Đợt chưa có vòng xét chọn');
    }
    const upd = { status: d.status, updated_at: T() };
    if (d.status === 'cancelled') Object.assign(upd, { cancelled_at: T(), cancel_reason: d.reason });
    if (d.status === 'closed') upd.closed_at = T();
    if (c.status === 'finalized' && d.status === 'in_progress') {
      db.run('UPDATE rc_candidates SET result = NULL, rank_no = NULL, total_score = NULL, final_score = NULL, priority_points = NULL, result_note = NULL WHERE campaign_id = ?', c.id);
      Object.assign(upd, { finalized_at: null, finalized_by: null });
    }
    db.update('rc_campaigns', c.id, upd);
    svc.hist(c.id, null, req.user.id, 'status', `chuyển trạng thái: ${svc.CAMPAIGN_STATUS[d.status]}${d.reason ? ` (${d.reason})` : ''}`);
    audit.log(req, 'recruit.campaign.status', 'rc_campaign', c.id, `Đợt ${c.title}: ${svc.CAMPAIGN_STATUS[d.status]}`);
    res.json({ ok: true });
  }));

  // ------------------------------------------------------------------ VỊ TRÍ, CHỈ TIÊU
  const posSchema = {
    position_ref: { type: 'int' }, position_name: { type: 'string', max: 300, label: 'Vị trí việc làm' }, department_id: { type: 'int' },
    quota: { type: 'int', required: true, min: 1, max: 500, label: 'Chỉ tiêu' }, requirements: { type: 'string', max: 5000 }, sort_order: { type: 'int' },
  };
  async function checkPos(d, partial = false) {
    if (d.position_ref) { const list = await svc.hrmPositions(); const p = list && list.find((x) => x.id === d.position_ref); if (!p) throw badRequest('Vị trí việc làm không có trong danh mục'); if (!d.position_name) d.position_name = p.name; }
    if (d.department_id && !db.get('SELECT 1 FROM departments WHERE id = ? AND deleted_at IS NULL', d.department_id)) throw badRequest('Phòng không tồn tại');
    if ((!partial && !d.position_name) || d.position_name === '') throw badRequest('Vị trí việc làm là bắt buộc');
    return d;
  }
  r.post('/campaigns/:id/positions', ah(async (req, res) => {
    const { c, a } = loadCampaign(req); needConfig(a); notLocked(c);
    const d = await checkPos(validate(req.body, posSchema));
    const id = db.insert('rc_campaign_positions', { ...d, campaign_id: c.id, created_at: T(), updated_at: T() });
    audit.log(req, 'recruit.position', 'rc_campaign', c.id, `Thêm vị trí ${d.position_name} (chỉ tiêu ${d.quota})`);
    res.json({ id });
  }));
  r.put('/campaigns/:id/positions/:pid', ah(async (req, res) => {
    const { c, a } = loadCampaign(req); needConfig(a); notLocked(c);
    const p = db.get('SELECT * FROM rc_campaign_positions WHERE id = ? AND campaign_id = ? AND deleted_at IS NULL', toInt(req.params.pid), c.id);
    if (!p) throw notFound('Không tìm thấy vị trí');
    const d = await checkPos(validate(req.body, posSchema, { partial: true }), true);
    db.update('rc_campaign_positions', p.id, { ...d, updated_at: T() });
    audit.log(req, 'recruit.position', 'rc_campaign', c.id, `Sửa vị trí ${p.position_name}`);
    res.json({ ok: true });
  }));
  r.delete('/campaigns/:id/positions/:pid', ah(async (req, res) => {
    const { c, a } = loadCampaign(req); needConfig(a); notLocked(c);
    const p = db.get('SELECT * FROM rc_campaign_positions WHERE id = ? AND campaign_id = ? AND deleted_at IS NULL', toInt(req.params.pid), c.id);
    if (!p) throw notFound('Không tìm thấy vị trí');
    if (db.value('SELECT COUNT(*) FROM rc_candidates WHERE cpos_id = ? AND deleted_at IS NULL', p.id)) throw badRequest('Vị trí đã có ứng viên đăng ký, không xóa được');
    db.update('rc_campaign_positions', p.id, { deleted_at: T() });
    audit.log(req, 'recruit.position', 'rc_campaign', c.id, `Xóa vị trí ${p.position_name}`);
    res.json({ ok: true });
  }));

  // ------------------------------------------------------------------ HỘI ĐỒNG
  r.put('/campaigns/:id/council', ah(async (req, res) => {
    const { c, a } = loadCampaign(req); needConfig(a); notLocked(c);
    const list = Array.isArray((req.body || {}).members) ? req.body.members : null;
    if (!list) throw badRequest('Danh sách thành viên không hợp lệ');
    const seen = new Set();
    const members = list.map((m) => {
      const v = validate(m, { user_id: { type: 'int', required: true, label: 'Thành viên' }, role: { type: 'enum', values: Object.keys(svc.COUNCIL_ROLES), required: true, label: 'Vai trò' }, note: { type: 'string', max: 300 } });
      if (seen.has(v.user_id)) throw badRequest('Một người chỉ giữ một vai trò trong hội đồng');
      seen.add(v.user_id);
      if (!db.get(`SELECT 1 FROM users WHERE id = ? AND status = 'active' AND deleted_at IS NULL`, v.user_id)) throw badRequest('Thành viên hội đồng không hợp lệ');
      return v;
    });
    if (members.filter((m) => m.role === 'chair').length > 1) throw badRequest('Hội đồng chỉ có một Chủ tịch');
    const before = new Set(svc.council(c.id).map((m) => m.user_id));
    db.tx(() => {
      db.run('DELETE FROM rc_council WHERE campaign_id = ?', c.id);
      for (const m of members) db.run('INSERT INTO rc_council (campaign_id, user_id, role, note, created_at) VALUES (?, ?, ?, ?, ?)', c.id, m.user_id, m.role, m.note || null, T());
      // Người không còn trong hội đồng thì không còn là người chấm theo lịch
      const ids = members.map((m) => m.user_id);
      db.run(`DELETE FROM rc_schedule_graders WHERE schedule_id IN (SELECT id FROM rc_schedules WHERE campaign_id = ?) ${ids.length ? `AND user_id NOT IN (${ids.map(() => '?').join(',')})` : ''}`, c.id, ...ids);
    });
    const added = members.filter((m) => !before.has(m.user_id)).map((m) => m.user_id);
    if (added.length) notify.send(added, { type: 'recruit.council', title: `Bạn được phân công vào hội đồng tuyển dụng: ${c.title}`, link: `/recruit/campaigns/${c.id}`, entity: 'rc_campaign', entityId: c.id, actorId: req.user.id });
    svc.hist(c.id, null, req.user.id, 'council', `cập nhật hội đồng: ${members.length} thành viên`);
    audit.log(req, 'recruit.council', 'rc_campaign', c.id, `Cập nhật hội đồng tuyển dụng ${c.title}: ${members.length} thành viên`, { members });
    res.json({ ok: true });
  }));

  // ------------------------------------------------------------------ VÒNG VÀ TIÊU CHÍ
  const roundSchema = {
    name: { type: 'string', required: true, max: 300, label: 'Tên vòng' }, kind: { type: 'enum', values: Object.keys(svc.ROUND_KINDS), required: true, label: 'Nội dung' },
    scoring: { type: 'enum', values: Object.keys(svc.SCORING), required: true, label: 'Cách đánh giá' },
    max_score: { type: 'number', min: 1, max: 1000, label: 'Thang điểm' }, pass_score: { type: 'number', min: 0, max: 1000, label: 'Điểm đạt' },
    is_final: { type: 'bool' }, description: { type: 'string', max: 3000 },
  };
  const hasResults = (rid) => !!db.get(`SELECT 1 FROM rc_round_results WHERE round_id = ? UNION SELECT 1 FROM rc_scores WHERE round_id = ? AND status = 'submitted'`, rid, rid);
  const loadRound = (c, rid) => { const rd = svc.getRound(toInt(rid)); if (!rd || rd.campaign_id !== c.id) throw notFound('Không tìm thấy vòng'); return rd; };
  const resequence = (cid) => svc.rounds(cid).forEach((rd, i) => { if (rd.seq !== i + 1) db.update('rc_rounds', rd.id, { seq: i + 1 }); });
  r.post('/campaigns/:id/rounds', ah(async (req, res) => {
    const { c, a } = loadCampaign(req); needConfig(a); notLocked(c);
    const d = validate(req.body, roundSchema);
    const seq = (db.value('SELECT MAX(seq) FROM rc_rounds WHERE campaign_id = ? AND deleted_at IS NULL', c.id) || 0) + 1;
    const id = db.tx(() => {
      if (d.is_final) db.run('UPDATE rc_rounds SET is_final = 0 WHERE campaign_id = ?', c.id);
      return db.insert('rc_rounds', { ...d, max_score: d.max_score || 100, pass_score: d.pass_score ?? 50, is_final: d.is_final ? 1 : 0, campaign_id: c.id, seq, created_at: T(), updated_at: T() });
    });
    audit.log(req, 'recruit.round', 'rc_campaign', c.id, `Thêm ${d.name}`);
    res.json({ id });
  }));
  r.post('/campaigns/:id/rounds/defaults', ah(async (req, res) => {
    const { c, a } = loadCampaign(req); needConfig(a); notLocked(c);
    const rs = svc.rounds(c.id);
    if (rs.some((rd) => hasResults(rd.id))) throw badRequest('Đã có kết quả chấm, không thay bộ vòng mặc định được');
    db.tx(() => {
      for (const rd of rs) { db.update('rc_rounds', rd.id, { deleted_at: T() }); }
      insertRounds(c.id, svc.defaultRounds(c.method));
      db.run('UPDATE rc_candidates SET round_seq = 1 WHERE campaign_id = ? AND round_seq > 2', c.id);
    });
    audit.log(req, 'recruit.round', 'rc_campaign', c.id, 'Áp dụng bộ vòng mặc định theo hình thức tuyển dụng');
    res.json({ ok: true });
  }));
  r.put('/campaigns/:id/rounds/:rid', ah(async (req, res) => {
    const { c, a } = loadCampaign(req); needConfig(a); notLocked(c);
    const rd = loadRound(c, req.params.rid);
    const d = validate(req.body, roundSchema, { partial: true });
    if ((d.scoring && d.scoring !== rd.scoring) && hasResults(rd.id)) throw badRequest('Vòng đã có kết quả, không đổi cách đánh giá được');
    db.tx(() => {
      if (d.is_final) db.run('UPDATE rc_rounds SET is_final = 0 WHERE campaign_id = ?', c.id);
      db.update('rc_rounds', rd.id, { ...d, updated_at: T() });
    });
    audit.log(req, 'recruit.round', 'rc_campaign', c.id, `Sửa ${rd.name}`);
    res.json({ ok: true });
  }));
  r.delete('/campaigns/:id/rounds/:rid', ah(async (req, res) => {
    const { c, a } = loadCampaign(req); needConfig(a); notLocked(c);
    const rd = loadRound(c, req.params.rid);
    if (hasResults(rd.id)) throw badRequest('Vòng đã có kết quả chấm, không xóa được');
    if (db.value(`SELECT COUNT(*) FROM rc_candidates WHERE campaign_id = ? AND deleted_at IS NULL AND round_seq >= ? AND round_seq > 1`, c.id, rd.seq)) throw badRequest('Có ứng viên đang ở vòng này hoặc vòng sau, không xóa được');
    db.tx(() => { db.update('rc_rounds', rd.id, { deleted_at: T() }); db.run('UPDATE rc_schedules SET round_id = NULL WHERE round_id = ?', rd.id); resequence(c.id); });
    audit.log(req, 'recruit.round', 'rc_campaign', c.id, `Xóa ${rd.name}`);
    res.json({ ok: true });
  }));
  r.put('/campaigns/:id/rounds/:rid/criteria', ah(async (req, res) => {
    const { c, a } = loadCampaign(req); needConfig(a); notLocked(c);
    const rd = loadRound(c, req.params.rid);
    const list = Array.isArray((req.body || {}).criteria) ? req.body.criteria : null;
    if (!list) throw badRequest('Danh sách tiêu chí không hợp lệ');
    if (db.get(`SELECT 1 FROM rc_scores WHERE round_id = ? AND status = 'submitted'`, rd.id)) throw badRequest('Đã có phiếu chấm nộp theo tiêu chí hiện tại, không sửa tiêu chí được');
    const items = list.map((x) => validate(x, { id: { type: 'int' }, name: { type: 'string', required: true, max: 300, label: 'Tên tiêu chí' }, max_score: { type: 'number', required: true, min: 0.5, max: 1000, label: 'Điểm tối đa' }, description: { type: 'string', max: 1000 } }));
    const sum = items.reduce((s, x) => s + x.max_score, 0);
    if (items.length && Math.abs(sum - Number(rd.max_score)) > 0.001) throw badRequest(`Tổng điểm tối đa các tiêu chí (${sum}) phải bằng thang điểm của vòng (${rd.max_score})`);
    db.tx(() => {
      const keep = new Set();
      items.forEach((x, i) => {
        const cur = x.id ? db.get('SELECT id FROM rc_criteria WHERE id = ? AND round_id = ? AND deleted_at IS NULL', x.id, rd.id) : null;
        if (cur) { db.update('rc_criteria', cur.id, { name: x.name, max_score: x.max_score, description: x.description || null, sort_order: i }); keep.add(cur.id); } else keep.add(db.insert('rc_criteria', { round_id: rd.id, name: x.name, max_score: x.max_score, description: x.description || null, sort_order: i, created_at: T() }));
      });
      for (const cr of svc.criteria(rd.id)) if (!keep.has(cr.id)) db.update('rc_criteria', cr.id, { deleted_at: T() });
    });
    audit.log(req, 'recruit.criteria', 'rc_campaign', c.id, `Cập nhật ${items.length} tiêu chí chấm ${rd.name}`);
    res.json({ ok: true });
  }));

  // ------------------------------------------------------------------ ỨNG VIÊN
  /**
   * Trường hồ sơ trả cho người KHÔNG có `recruit.manage` (thành viên hội đồng): danh sách CHO PHÉP, dựng đối tượng mới
   * nên cột thêm sau vào `rc_candidates` không tự lọt. Chủ ý: GIỮ `birth_date`, `gender` (nhân thân cơ bản hội đồng cần
   * khi xét tuyển); BỎ thông tin liên hệ, ghi chú tự do (`note`, `reject_note`, `result_note`), `consent*`, `source` và
   * mọi khoá nội bộ (`created_by`, `rejected_by/at`, `hired_user_id`, `transferred_*`, `onboarding_id`, `anonymized_at`…).
   * Phải khớp `MEMBER_CAND_FIELDS` ở `platform-rust/crates/platform-web/src/recruit/campaign.rs`.
   */
  const MEMBER_CAND_FIELDS = [
    'id', 'campaign_id', 'cpos_id', 'position_name', 'full_name', 'birth_date', 'gender', 'education_level', 'major', 'school',
    'priority_code', 'priority_label', 'priority_points', 'round_seq', 'status', 'reject_reason', 'rejected_round',
    'result', 'rank_no', 'final_score', 'total_score',
  ];
  /** Hồ sơ theo quyền: người quản lý nhận nguyên bản; người khác chỉ nhận các trường trong `MEMBER_CAND_FIELDS`. */
  function candidateFor(full, manage) {
    if (manage) return full;
    const out = {};
    for (const k of MEMBER_CAND_FIELDS) out[k] = full[k] === undefined ? null : full[k];
    return out;
  }
  /**
   * Mốc công bố điểm tổng hợp cho hội đồng: đợt đã xác định kết quả (`finalize` ghi `final_score`/`total_score`/`rank_no`
   * vào hồ sơ và khoá chấm phiếu — `SCORING_OPEN` chỉ gồm `open`, `in_progress`). Mở lại đợt (`finalized` → `in_progress`)
   * thì chấm phiếu mở lại nên điểm vòng lại được che.
   */
  const RESULTS_PUBLISHED = ['finalized', 'announced', 'closed'];
  const resultsPublished = (c) => RESULTS_PUBLISHED.includes(c.status);
  /**
   * Kết quả vòng theo quyền. Người không được xem toàn bộ phiếu (`!allSheets`, uỷ viên thường) phải chấm ĐỘC LẬP:
   * chỉ nhận `passed` + khoá ghép; `score` chỉ có sau mốc công bố; `sheets`, `note`, `decided_by`, `decided_at` luôn null.
   */
  function roundResultFor(r, allSheets, published) {
    if (!r || allSheets) return r;
    return { candidate_id: r.candidate_id, round_id: r.round_id, passed: r.passed, score: published ? r.score : null, sheets: null, note: null, decided_by: null, decided_at: null };
  }
  function candidateView(x, a) {
    const out = { ...x, position_name: posLabel(x.cpos_id), reject_reason: svc.reasonName(x.reject_reason_id), priority_label: (svc.priorities().find((p) => p.code === x.priority_code) || {}).label || null };
    return candidateFor(out, a.manageCandidates);
  }
  r.get('/campaigns/:id/candidates', (req, res) => {
    const { c, a } = loadCampaign(req); needCand(a);
    const rs = svc.rounds(c.id);
    const rows = db.all('SELECT * FROM rc_candidates WHERE campaign_id = ? AND deleted_at IS NULL ORDER BY full_name, id', c.id);
    const results = db.all(`SELECT rr.* FROM rc_round_results rr JOIN rc_candidates x ON x.id = rr.candidate_id WHERE x.campaign_id = ?`, c.id);
    const mine = db.all(`SELECT s.candidate_id, s.round_id, s.status, s.total FROM rc_scores s JOIN rc_candidates x ON x.id = s.candidate_id WHERE x.campaign_id = ? AND s.grader_id = ?`, c.id, req.user.id);
    const sheetCounts = db.all(`SELECT s.candidate_id, s.round_id, COUNT(*) AS n FROM rc_scores s JOIN rc_candidates x ON x.id = s.candidate_id WHERE x.campaign_id = ? AND s.status = 'submitted' GROUP BY s.candidate_id, s.round_id`, c.id);
    const files = db.all(`SELECT entity_id, COUNT(*) AS n FROM files WHERE entity = 'rc_candidate' AND deleted_at IS NULL AND entity_id IN (SELECT id FROM rc_candidates WHERE campaign_id = ?) GROUP BY entity_id`, c.id);
    const dup = a.manageCandidates ? new Map(rows.filter((x) => !x.anonymized_at).map((x) => [x.id, svc.findDuplicates(x, { excludeId: x.id }).length])) : new Map();
    const published = resultsPublished(c);
    res.json({
      rounds: rs.map((rd) => ({ id: rd.id, seq: rd.seq, name: rd.name, scoring: rd.scoring, max_score: rd.max_score, pass_score: rd.pass_score, is_final: rd.is_final })),
      positions: svc.positionsOf(c.id),
      items: rows.map((x) => ({
        ...candidateView(x, a),
        results: results.filter((rr) => rr.candidate_id === x.id).map((rr) => roundResultFor(rr, a.allSheets, published)),
        my_sheets: mine.filter((m) => m.candidate_id === x.id),
        // Số phiếu đã nộp: uỷ viên thường không nhận (cùng với điểm tổng hợp, đủ để suy ra điểm người khác).
        sheet_counts: a.allSheets ? sheetCounts.filter((m) => m.candidate_id === x.id) : [],
        file_count: (files.find((f) => f.entity_id === x.id) || {}).n || 0,
        duplicates: dup.get(x.id) || 0,
      })),
    });
  });
  const candSchema = {
    cpos_id: { type: 'int', required: true, label: 'Vị trí dự tuyển' }, full_name: { type: 'string', required: true, max: 120, label: 'Họ và tên' },
    birth_date: { type: 'date', label: 'Ngày sinh' }, gender: { type: 'enum', values: svc.GENDERS, label: 'Giới tính' },
    phone: { type: 'string', max: 30, label: 'Điện thoại' }, email: { type: 'string', max: 120, label: 'Email' }, address: { type: 'string', max: 300 },
    education_level: { type: 'string', max: 200 }, major: { type: 'string', max: 200 }, school: { type: 'string', max: 300 },
    priority_code: { type: 'string', max: 20 }, note: { type: 'string', max: 3000 }, consent: { type: 'bool' },
  };
  function checkCand(c, d) {
    for (const k of Object.keys(d)) if (d[k] === '') d[k] = null;
    if (d.full_name === null) throw badRequest('Họ và tên là bắt buộc');
    if (d.cpos_id !== undefined && !db.get('SELECT 1 FROM rc_campaign_positions WHERE id = ? AND campaign_id = ? AND deleted_at IS NULL', d.cpos_id, c.id)) throw badRequest('Vị trí dự tuyển không thuộc đợt này');
    if (d.email) { d.email = d.email.toLowerCase(); if (!ctx.mail.EMAIL_RE.test(d.email)) throw badRequest('Email không hợp lệ'); }
    if (d.birth_date && !svc.validBirth(d.birth_date)) throw badRequest('Ngày sinh không hợp lệ');
    if (d.priority_code && !svc.priorities().some((p) => p.code === d.priority_code)) throw badRequest('Đối tượng ưu tiên không hợp lệ');
    if (d.priority_code === '') d.priority_code = null;
    return d;
  }
  r.post('/campaigns/:id/candidates', ah(async (req, res) => {
    const { c, a } = loadCampaign(req); needManageCand(a); notLocked(c);
    if (c.status === 'finalized') throw badRequest('Đợt đã xác định kết quả, không thêm ứng viên');
    const d = checkCand(c, validate(req.body, candSchema));
    const dups = svc.findDuplicates({ ...d, campaign_id: c.id });
    if (dups.some((x) => x.same_campaign) && !req.body.force) throw conflict(`Có thể trùng hồ sơ đã có trong đợt: ${dups.filter((x) => x.same_campaign).map((x) => `${x.full_name} (${x.reasons.join(', ')})`).join('; ')}`);
    const id = db.insert('rc_candidates', { ...d, campaign_id: c.id, consent_at: d.consent ? T() : null, round_seq: 1, status: 'active', source: 'manual', created_by: req.user.id, created_at: T(), updated_at: T() });
    if (Array.isArray(req.body.file_ids) && req.body.file_ids.length) ctx.files.attach(req.user, req.body.file_ids, 'rc_candidate', id);
    svc.hist(c.id, id, req.user.id, 'create', 'tiếp nhận hồ sơ dự tuyển');
    audit.log(req, 'recruit.candidate.create', 'rc_candidate', id, `Tiếp nhận hồ sơ ứng viên #${id} (đợt ${c.code || c.id})`);
    res.json({ id, duplicates: dups });
  }));
  r.get('/campaigns/:id/import-template', (req, res) => {
    const { c, a } = loadCampaign(req); needManageCand(a);
    const pos = svc.positionsOf(c.id);
    const cols = svc.IMPORT_COLS.map(([key, label]) => ({ key, label: key === 'full_name' ? `${label} (*)` : label, type: key === 'phone' ? 'text' : undefined }));
    sendCsv(res, 'mau-nhap-ung-vien.csv', cols, [{
      full_name: 'Nguyễn Văn A', birth_date: '15/08/1998', gender: 'Nam', phone: '0901234567', email: 'nguyenvana@example.com', address: 'Phường Bình Quới, TP.HCM',
      education_level: 'Đại học', major: 'Kỹ thuật xây dựng', school: 'Trường Đại học Kiến trúc TP.HCM', position: pos[0] ? pos[0].position_name : '',
      priority: '', consent: 'Có', note: `Mã đối tượng ưu tiên: ${svc.priorities().map((p) => `${p.code} (+${p.points})`).join(', ')}`,
    }]);
  });
  r.post('/campaigns/:id/import', ah(async (req, res) => {
    const { c, a } = loadCampaign(req); needManageCand(a); notLocked(c);
    if (c.status === 'finalized') throw badRequest('Đợt đã xác định kết quả, không nhập thêm ứng viên');
    const b = req.body || {};
    const name = String(b.filename || '').toLowerCase();
    let buf;
    try { buf = Buffer.from(String(b.data || ''), 'base64'); } catch (_) { throw badRequest('Dữ liệu tệp không hợp lệ'); }
    if (!buf.length) throw badRequest('Tệp trống');
    if (buf.length > 3 * 1024 * 1024) throw badRequest('Tệp quá lớn (tối đa 3 MB)');
    let table;
    if (name.endsWith('.xlsx')) {
      try { const sheets = require('../../lib/xlsx').readXlsx(buf); table = (sheets[0] || { rows: [] }).rows; } catch (e) { throw badRequest('Không đọc được tệp Excel (.xlsx)'); }
    } else if (name.endsWith('.csv') || name.endsWith('.txt')) table = svc.parseCsv(buf.toString('utf8'));
    else throw badRequest('Chỉ nhận tệp Excel .xlsx hoặc .csv');
    if (table.length > 2001) throw badRequest('Mỗi lần nhập tối đa 2.000 dòng');
    const parsed = svc.parseImport(c, table);
    const skipDup = b.skip_duplicates !== false;
    const rows = parsed.rows.map((x) => ({ ...x, skip: x.errors.length > 0 || (skipDup && x.duplicates.some((d) => d.same_campaign)) }));
    const summary = { total: rows.length, valid: rows.filter((x) => !x.errors.length).length, errors: rows.filter((x) => x.errors.length).length, duplicates: rows.filter((x) => x.duplicates.length).length, unknown_headers: parsed.unknownHeaders };
    if (b.dry_run) return res.json({ ...summary, rows: rows.map((x) => ({ line: x.line, full_name: x.data.full_name, position: posLabel(x.data.cpos_id), errors: x.errors, duplicates: x.duplicates.map((d) => ({ campaign_title: d.campaign_title, full_name: d.full_name, same_campaign: d.same_campaign, reasons: d.reasons })), skip: x.skip })) });
    let imported = 0;
    db.tx(() => {
      for (const x of rows) {
        if (x.skip) continue;
        const id = db.insert('rc_candidates', { ...x.data, consent_at: x.data.consent ? T() : null, round_seq: 1, status: 'active', source: 'import', created_by: req.user.id, created_at: T(), updated_at: T() });
        svc.hist(c.id, id, req.user.id, 'import', 'nhập hồ sơ từ tệp');
        imported++;
      }
    });
    audit.log(req, 'recruit.candidate.import', 'rc_campaign', c.id, `Nhập ${imported} hồ sơ ứng viên từ tệp (đợt ${c.code || c.id})`);
    res.json({ ...summary, imported, skipped: rows.length - imported });
  }));
  r.get('/candidates/:cid', (req, res) => {
    const { x, c, a } = loadCandidate(req);
    const rs = svc.rounds(c.id);
    const sheets = db.all(`SELECT s.*, u.full_name AS grader_name FROM rc_scores s LEFT JOIN users u ON u.id = s.grader_id WHERE s.candidate_id = ? ${a.allSheets ? '' : 'AND s.grader_id = ?'} ORDER BY s.round_id, u.full_name`, x.id, ...(a.allSheets ? [] : [req.user.id]))
      .map((s) => ({ ...s, items: JSON.parse(s.items || '{}') }));
    const published = resultsPublished(c);
    // Lịch sử: người không quản lý chỉ nhận các cột hiển thị; uỷ viên thường không thấy dòng "nhập kết quả vòng"
    // (nội dung có điểm) trước mốc công bố.
    const histCols = a.manageCandidates ? 'h.*' : 'h.id, h.created_at, h.action, h.text';
    const histHide = !a.allSheets && !published ? `AND h.action <> 'result'` : '';
    res.json({
      ...candidateView(x, a), campaign: { id: c.id, title: c.title, code: c.code, status: c.status, method: c.method }, access: a,
      rounds: rs.map((rd) => ({ ...rd, criteria: rd.scoring === 'sheet' ? svc.criteria(rd.id) : [], result: roundResultFor(svc.resultOf(x.id, rd.id), a.allSheets, published) })),
      sheets, duplicates: a.manageCandidates && !x.anonymized_at ? svc.findDuplicates(x, { excludeId: x.id }) : [],
      history: db.all(`SELECT ${histCols}, u.full_name AS user_name FROM rc_history h LEFT JOIN users u ON u.id = h.user_id WHERE h.candidate_id = ? ${histHide} ORDER BY h.id DESC LIMIT 100`, x.id),
      hired_user: a.manageCandidates && x.hired_user_id ? db.get('SELECT id, username, full_name FROM users WHERE id = ?', x.hired_user_id) : null,
    });
  });
  r.put('/candidates/:cid', ah(async (req, res) => {
    const { x, c, a } = loadCandidate(req); needManageCand(a); notLocked(c);
    if (x.anonymized_at) throw badRequest('Hồ sơ đã ẩn danh');
    const d = checkCand(c, validate(req.body, candSchema, { partial: true }));
    if (d.consent && !x.consent) d.consent_at = T();
    if (d.priority_code !== undefined && c.status === 'finalized') throw badRequest('Đợt đã xác định kết quả; mở lại đợt trước khi đổi đối tượng ưu tiên');
    db.update('rc_candidates', x.id, { ...d, updated_at: T() });
    if (Array.isArray(req.body.file_ids) && req.body.file_ids.length) ctx.files.attach(req.user, req.body.file_ids, 'rc_candidate', x.id);
    svc.hist(c.id, x.id, req.user.id, 'update', 'cập nhật hồ sơ');
    audit.log(req, 'recruit.candidate.update', 'rc_candidate', x.id, `Cập nhật hồ sơ ứng viên #${x.id}`, { fields: Object.keys(d) });
    res.json({ ok: true });
  }));
  r.delete('/candidates/:cid', ah(async (req, res) => {
    const { x, c, a } = loadCandidate(req); needManageCand(a); notLocked(c);
    if (c.status === 'finalized') throw badRequest('Đợt đã xác định kết quả, không xóa hồ sơ được');
    db.update('rc_candidates', x.id, { deleted_at: T() });
    svc.hist(c.id, x.id, req.user.id, 'delete', 'xóa hồ sơ (nhập nhầm)');
    audit.log(req, 'recruit.candidate.delete', 'rc_candidate', x.id, `Xóa hồ sơ ứng viên #${x.id}`);
    res.json({ ok: true });
  }));
  const stageOpen = (c) => { notLocked(c); if (c.status === 'finalized') throw badRequest('Đợt đã xác định kết quả; mở lại đợt (Đang tổ chức xét chọn) để thay đổi'); };
  r.post('/candidates/:cid/move', ah(async (req, res) => {
    const { x, c, a } = loadCandidate(req); needManageCand(a); stageOpen(c);
    const d = validate(req.body, { round_seq: { type: 'int', required: true, min: 1, label: 'Vòng' } });
    const rd = svc.rounds(c.id).find((y) => y.seq === d.round_seq);
    if (!rd) throw badRequest('Vòng không tồn tại');
    if (x.status !== 'active') throw badRequest('Ứng viên đã bị loại; khôi phục trước khi chuyển vòng');
    db.update('rc_candidates', x.id, { round_seq: d.round_seq, updated_at: T() });
    svc.hist(c.id, x.id, req.user.id, 'move', `chuyển sang ${rd.name}`);
    audit.log(req, 'recruit.candidate.move', 'rc_candidate', x.id, `Chuyển ứng viên #${x.id} sang ${rd.name}`);
    res.json({ ok: true });
  }));
  r.post('/candidates/:cid/reject', ah(async (req, res) => {
    const { x, c, a } = loadCandidate(req); needManageCand(a); stageOpen(c);
    const d = validate(req.body, { reason_id: { type: 'int', required: true, label: 'Lý do loại' }, note: { type: 'string', max: 2000 } });
    const reason = db.get('SELECT * FROM rc_reject_reasons WHERE id = ? AND deleted_at IS NULL', d.reason_id);
    if (!reason) throw badRequest('Lý do loại không có trong danh mục');
    if (x.status === 'rejected') throw badRequest('Ứng viên đã bị loại');
    db.update('rc_candidates', x.id, { status: 'rejected', reject_reason_id: reason.id, reject_note: d.note || null, rejected_round: x.round_seq, rejected_at: T(), rejected_by: req.user.id, updated_at: T() });
    svc.hist(c.id, x.id, req.user.id, 'reject', `loại hồ sơ: ${reason.name}`);
    audit.log(req, 'recruit.candidate.reject', 'rc_candidate', x.id, `Loại ứng viên #${x.id}: ${reason.name}`);
    res.json({ ok: true });
  }));
  r.post('/candidates/:cid/restore', ah(async (req, res) => {
    const { x, c, a } = loadCandidate(req); needManageCand(a); stageOpen(c);
    if (x.status !== 'rejected') throw badRequest('Ứng viên không ở trạng thái bị loại');
    const seq = toInt((req.body || {}).round_seq) || x.rejected_round || x.round_seq;
    if (!svc.rounds(c.id).some((y) => y.seq === seq)) throw badRequest('Vòng không tồn tại');
    db.update('rc_candidates', x.id, { status: 'active', round_seq: seq, reject_reason_id: null, reject_note: null, rejected_round: null, rejected_at: null, rejected_by: null, updated_at: T() });
    svc.hist(c.id, x.id, req.user.id, 'restore', 'khôi phục hồ sơ');
    audit.log(req, 'recruit.candidate.restore', 'rc_candidate', x.id, `Khôi phục ứng viên #${x.id}`);
    res.json({ ok: true });
  }));

  // ------------------------------------------------------------------ KẾT QUẢ VÒNG, PHIẾU CHẤM
  r.put('/candidates/:cid/rounds/:rid/result', ah(async (req, res) => {
    const { x, c, a } = loadCandidate(req); stageOpen(c);
    if (!a.secretary) throw forbidden('Chỉ thư ký hội đồng hoặc người quản lý tuyển dụng nhập kết quả vòng');
    const rd = loadRound(c, req.params.rid);
    if (rd.scoring === 'sheet') throw badRequest('Vòng này chấm bằng phiếu của hội đồng; dùng “Tổng hợp điểm”');
    if (x.status !== 'active' || x.round_seq < rd.seq) throw badRequest('Ứng viên chưa đến vòng này');
    const d = validate(req.body, { score: { type: 'number', min: 0, max: Number(rd.max_score), label: 'Điểm' }, passed: { type: 'bool' }, note: { type: 'string', max: 1000 } });
    let passed = d.passed;
    if (rd.scoring === 'direct') {
      if (d.score === undefined || d.score === null) throw badRequest('Nhập điểm');
      passed = d.score >= Number(rd.pass_score) ? 1 : 0;
    } else if (passed === undefined) throw badRequest('Chọn đạt hoặc không đạt');
    db.run(`INSERT INTO rc_round_results (candidate_id, round_id, score, passed, note, decided_by, decided_at) VALUES (?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(candidate_id, round_id) DO UPDATE SET score = excluded.score, passed = excluded.passed, note = excluded.note, decided_by = excluded.decided_by, decided_at = excluded.decided_at`,
    x.id, rd.id, rd.scoring === 'direct' ? d.score : (passed ? Number(rd.max_score) : 0), passed, d.note || null, req.user.id, T());
    svc.hist(c.id, x.id, req.user.id, 'result', `${rd.name}: ${rd.scoring === 'direct' ? `${d.score} điểm, ` : ''}${passed ? 'đạt' : 'không đạt'}`);
    audit.log(req, 'recruit.round.result', 'rc_candidate', x.id, `Nhập kết quả ${rd.name} cho ứng viên #${x.id}`);
    res.json({ ok: true, passed });
  }));
  r.get('/candidates/:cid/rounds/:rid/sheet', (req, res) => {
    const { x, c, a } = loadCandidate(req);
    const rd = loadRound(c, req.params.rid);
    if (rd.scoring !== 'sheet') throw badRequest('Vòng này không chấm bằng phiếu');
    const s = db.get('SELECT * FROM rc_scores WHERE candidate_id = ? AND round_id = ? AND grader_id = ?', x.id, rd.id, req.user.id);
    res.json({
      candidate: { id: x.id, full_name: x.full_name, position_name: posLabel(x.cpos_id), round_seq: x.round_seq, status: x.status },
      round: rd, criteria: svc.criteria(rd.id), sheet: s ? { ...s, items: JSON.parse(s.items || '{}') } : null,
      can_score: a.score && SCORING_OPEN.includes(c.status) && x.status === 'active' && x.round_seq >= rd.seq && (!s || s.status !== 'submitted'),
    });
  });
  r.put('/candidates/:cid/rounds/:rid/sheet', ah(async (req, res) => {
    const { x, c, a } = loadCandidate(req);
    if (!a.score) throw forbidden('Chỉ thành viên hội đồng của đợt được chấm điểm');
    if (!SCORING_OPEN.includes(c.status)) throw badRequest('Đợt tuyển dụng không ở giai đoạn chấm điểm');
    const rd = loadRound(c, req.params.rid);
    if (rd.scoring !== 'sheet') throw badRequest('Vòng này không chấm bằng phiếu');
    if (x.status !== 'active' || x.round_seq < rd.seq) throw badRequest('Ứng viên không ở vòng này');
    const crit = svc.criteria(rd.id);
    if (!crit.length) throw badRequest('Vòng chưa có tiêu chí chấm');
    const cur = db.get('SELECT * FROM rc_scores WHERE candidate_id = ? AND round_id = ? AND grader_id = ?', x.id, rd.id, req.user.id);
    if (cur && cur.status === 'submitted') throw badRequest('Phiếu chấm đã nộp; đề nghị thư ký hội đồng trả lại nếu cần sửa');
    const b = req.body || {};
    const items = {};
    for (const cr of crit) {
      const raw = b.items ? b.items[cr.id] : undefined;
      if (raw === undefined || raw === null || raw === '') continue;
      const v = Number(raw);
      if (!Number.isFinite(v) || v < 0 || v > Number(cr.max_score)) throw badRequest(`Điểm tiêu chí “${cr.name}” phải từ 0 đến ${cr.max_score}`);
      items[cr.id] = Math.round(v * 100) / 100;
    }
    const submit = !!b.submit;
    if (submit && crit.some((cr) => items[cr.id] === undefined)) throw badRequest('Chấm đủ tất cả tiêu chí trước khi nộp phiếu');
    const comment = b.comment ? String(b.comment).slice(0, 2000) : null;
    const total = svc.sheetTotal(items, crit);
    const data = { items: JSON.stringify(items), total, comment, status: submit ? 'submitted' : 'draft', submitted_at: submit ? T() : null, updated_at: T() };
    if (cur) db.update('rc_scores', cur.id, data); else db.insert('rc_scores', { ...data, candidate_id: x.id, round_id: rd.id, grader_id: req.user.id, created_at: T() });
    if (submit) {
      svc.hist(c.id, x.id, req.user.id, 'score', `nộp phiếu chấm ${rd.name}`);
      audit.log(req, 'recruit.score.submit', 'rc_candidate', x.id, `Nộp phiếu chấm ${rd.name} cho ứng viên #${x.id}`);
    }
    res.json({ ok: true, total, status: data.status });
  }));
  r.post('/scores/:scid/reopen', ah(async (req, res) => {
    const s = db.get('SELECT * FROM rc_scores WHERE id = ?', toInt(req.params.scid));
    if (!s) throw notFound('Không tìm thấy phiếu chấm');
    const { c, a } = loadCandidate(req, s.candidate_id);
    if (!a.secretary) throw forbidden('Chỉ thư ký hội đồng hoặc người quản lý tuyển dụng trả lại phiếu chấm');
    if (!SCORING_OPEN.includes(c.status)) throw badRequest('Đợt tuyển dụng không ở giai đoạn chấm điểm');
    db.update('rc_scores', s.id, { status: 'draft', submitted_at: null, updated_at: T() });
    notify.send([s.grader_id], { type: 'recruit.score', title: `Phiếu chấm được trả lại để chấm lại, đợt ${c.title}`, link: '/recruit/scoring', entity: 'rc_campaign', entityId: c.id, actorId: req.user.id });
    svc.hist(c.id, s.candidate_id, req.user.id, 'reopen', 'trả lại phiếu chấm để sửa');
    audit.log(req, 'recruit.score.reopen', 'rc_candidate', s.candidate_id, `Trả lại phiếu chấm #${s.id}`);
    res.json({ ok: true });
  }));
  r.get('/campaigns/:id/rounds/:rid/scores', (req, res) => {
    const { c, a } = loadCampaign(req);
    if (!a.allSheets) throw forbidden('Chỉ Chủ tịch, Phó Chủ tịch, thư ký hội đồng và người quản lý tuyển dụng xem bảng tổng hợp phiếu chấm');
    const rd = loadRound(c, req.params.rid);
    const cands = db.all(`SELECT id, full_name, cpos_id, status, round_seq FROM rc_candidates WHERE campaign_id = ? AND deleted_at IS NULL AND round_seq >= ? AND (status = 'active' OR rejected_round >= ?) ORDER BY full_name`, c.id, rd.seq, rd.seq);
    const sheets = db.all(`SELECT s.id, s.candidate_id, s.grader_id, s.total, s.status, s.submitted_at, u.full_name AS grader_name FROM rc_scores s LEFT JOIN users u ON u.id = s.grader_id
                           WHERE s.round_id = ? ORDER BY u.full_name`, rd.id);
    const graders = [...new Map(sheets.map((s) => [s.grader_id, { id: s.grader_id, full_name: s.grader_name }])).values()];
    res.json({
      round: rd, graders,
      rows: cands.map((x) => ({ ...x, position_name: posLabel(x.cpos_id), sheets: sheets.filter((s) => s.candidate_id === x.id), result: svc.resultOf(x.id, rd.id) })),
    });
  });
  r.post('/campaigns/:id/rounds/:rid/aggregate', ah(async (req, res) => {
    const { c, a } = loadCampaign(req);
    if (!a.secretary) throw forbidden('Chỉ thư ký hội đồng hoặc người quản lý tuyển dụng tổng hợp điểm');
    stageOpen(c);
    const rd = loadRound(c, req.params.rid);
    if (rd.scoring !== 'sheet') throw badRequest('Vòng này không chấm bằng phiếu');
    const out = svc.aggregateRound(rd, req.user.id);
    svc.hist(c.id, null, req.user.id, 'aggregate', `tổng hợp điểm ${rd.name}: ${out.updated} ứng viên`);
    audit.log(req, 'recruit.round.aggregate', 'rc_campaign', c.id, `Tổng hợp điểm ${rd.name}: ${out.updated} ứng viên`);
    res.json(out);
  }));
  r.post('/campaigns/:id/rounds/:rid/advance', ah(async (req, res) => {
    const { c, a } = loadCampaign(req); needManageCand(a); stageOpen(c);
    const rd = loadRound(c, req.params.rid);
    if (rd.scoring === 'sheet') svc.aggregateRound(rd, req.user.id);
    const out = svc.advanceRound(rd, req.user.id);
    if (c.status === 'open') db.update('rc_campaigns', c.id, { status: 'in_progress', updated_at: T() });
    audit.log(req, 'recruit.round.advance', 'rc_campaign', c.id, `Chốt ${rd.name}: chuyển vòng ${out.advanced}, loại ${out.rejected}, chưa có kết quả ${out.pending}`);
    res.json(out);
  }));

  // ------------------------------------------------------------------ LỊCH KIỂM TRA, PHỎNG VẤN
  const schedRow = (sid) => db.get('SELECT * FROM rc_schedules WHERE id = ? AND deleted_at IS NULL', sid);
  function schedDetail(s) {
    return {
      ...s, round_name: s.round_id ? (svc.getRound(s.round_id) || {}).name : null,
      graders: db.all('SELECT g.user_id, u.full_name FROM rc_schedule_graders g JOIN users u ON u.id = g.user_id WHERE g.schedule_id = ? ORDER BY u.full_name', s.id),
      candidates: db.all(`SELECT sc.candidate_id, sc.slot_at, sc.invite_status, sc.invited_at, x.full_name, x.email IS NOT NULL AS has_email, x.status, x.round_seq
                          FROM rc_schedule_candidates sc JOIN rc_candidates x ON x.id = sc.candidate_id AND x.deleted_at IS NULL WHERE sc.schedule_id = ? ORDER BY COALESCE(sc.slot_at, ''), x.full_name`, s.id),
    };
  }
  r.get('/campaigns/:id/schedules', (req, res) => {
    const { c, a } = loadCampaign(req); needCand(a);
    res.json(db.all('SELECT * FROM rc_schedules WHERE campaign_id = ? AND deleted_at IS NULL ORDER BY start_at, id', c.id).map(schedDetail));
  });
  const schedSchema = {
    round_id: { type: 'int', label: 'Vòng' }, title: { type: 'string', required: true, max: 300, label: 'Nội dung' },
    start_at: { type: 'datetime', required: true, label: 'Bắt đầu' }, end_at: { type: 'datetime', label: 'Kết thúc' },
    location: { type: 'string', max: 300, label: 'Địa điểm' }, note: { type: 'string', max: 2000 },
    grader_ids: { type: 'array', of: 'int' }, candidate_ids: { type: 'array', of: 'int' },
  };
  function saveSchedule(c, sid, d, isNew) {
    if (d.end_at && d.start_at && d.end_at <= d.start_at) throw badRequest('Giờ kết thúc phải sau giờ bắt đầu');
    if (d.round_id) loadRound(c, d.round_id);
    const councilIds = new Set(svc.council(c.id).map((m) => m.user_id));
    if (d.grader_ids && d.grader_ids.some((g) => !councilIds.has(g))) throw badRequest('Người chấm phải là thành viên hội đồng của đợt');
    if (d.candidate_ids) {
      const ok = new Set(db.all('SELECT id FROM rc_candidates WHERE campaign_id = ? AND deleted_at IS NULL', c.id).map((x) => x.id));
      if (d.candidate_ids.some((x) => !ok.has(x))) throw badRequest('Ứng viên không thuộc đợt này');
    }
    const { grader_ids: g, candidate_ids: cs, ...row } = d;
    return db.tx(() => {
      const id = isNew ? db.insert('rc_schedules', { ...row, campaign_id: c.id, created_at: T(), updated_at: T() }) : sid;
      if (!isNew) db.update('rc_schedules', id, { ...row, updated_at: T() });
      if (g) { db.run('DELETE FROM rc_schedule_graders WHERE schedule_id = ?', id); for (const u of [...new Set(g)]) db.run('INSERT INTO rc_schedule_graders (schedule_id, user_id) VALUES (?, ?)', id, u); }
      if (cs) {
        const keep = new Set(cs);
        db.all('SELECT candidate_id FROM rc_schedule_candidates WHERE schedule_id = ?', id).forEach((x) => { if (!keep.has(x.candidate_id)) db.run('DELETE FROM rc_schedule_candidates WHERE schedule_id = ? AND candidate_id = ?', id, x.candidate_id); });
        for (const x of keep) db.run('INSERT OR IGNORE INTO rc_schedule_candidates (schedule_id, candidate_id) VALUES (?, ?)', id, x);
      }
      return id;
    });
  }
  r.post('/campaigns/:id/schedules', ah(async (req, res) => {
    const { c, a } = loadCampaign(req);
    if (!a.secretary) throw forbidden('Chỉ thư ký hội đồng hoặc người quản lý tuyển dụng lập lịch');
    notLocked(c);
    const d = validate(req.body, schedSchema);
    if (req.body.all_in_round && d.round_id) {
      const rd = loadRound(c, d.round_id);
      d.candidate_ids = db.all(`SELECT id FROM rc_candidates WHERE campaign_id = ? AND deleted_at IS NULL AND status = 'active' AND round_seq = ?`, c.id, rd.seq).map((x) => x.id);
    }
    const id = saveSchedule(c, null, d, true);
    svc.hist(c.id, null, req.user.id, 'schedule', `lập lịch: ${d.title}, ${svc.fmtDT(d.start_at)}`);
    audit.log(req, 'recruit.schedule.create', 'rc_campaign', c.id, `Lập lịch ${d.title}`);
    res.json({ id });
  }));
  const loadSched = (req) => {
    const s = schedRow(toInt(req.params.sid));
    if (!s) throw notFound('Không tìm thấy lịch');
    const { c, a } = loadCampaign(req, s.campaign_id);
    needCand(a);
    return { s, c, a };
  };
  r.get('/schedules/:sid', (req, res) => { const { s } = loadSched(req); res.json(schedDetail(s)); });
  r.put('/schedules/:sid', ah(async (req, res) => {
    const { s, c, a } = loadSched(req);
    if (!a.secretary) throw forbidden('Chỉ thư ký hội đồng hoặc người quản lý tuyển dụng sửa lịch');
    notLocked(c);
    const d = validate(req.body, schedSchema, { partial: true });
    saveSchedule(c, s.id, { ...d, start_at: d.start_at || s.start_at, end_at: d.end_at !== undefined ? d.end_at : s.end_at }, false);
    if (Array.isArray(req.body.slots)) {
      for (const sl of req.body.slots) {
        const v = validate(sl, { candidate_id: { type: 'int', required: true }, slot_at: { type: 'datetime' } });
        db.run('UPDATE rc_schedule_candidates SET slot_at = ? WHERE schedule_id = ? AND candidate_id = ?', v.slot_at || null, s.id, v.candidate_id);
      }
    }
    audit.log(req, 'recruit.schedule.update', 'rc_campaign', c.id, `Sửa lịch ${s.title}`);
    res.json({ ok: true });
  }));
  r.delete('/schedules/:sid', ah(async (req, res) => {
    const { s, c, a } = loadSched(req);
    if (!a.secretary) throw forbidden('Chỉ thư ký hội đồng hoặc người quản lý tuyển dụng xóa lịch');
    db.update('rc_schedules', s.id, { deleted_at: T() });
    audit.log(req, 'recruit.schedule.delete', 'rc_campaign', c.id, `Xóa lịch ${s.title}`);
    res.json({ ok: true });
  }));
  r.post('/schedules/:sid/notify-council', ah(async (req, res) => {
    const { s, c, a } = loadSched(req);
    if (!a.secretary) throw forbidden('Chỉ thư ký hội đồng hoặc người quản lý tuyển dụng gửi thông báo');
    const det = schedDetail(s);
    const ids = req.body && req.body.all_council ? svc.council(c.id).map((m) => m.user_id) : det.graders.map((g) => g.user_id);
    if (!ids.length) throw badRequest('Lịch chưa có người chấm; chọn người chấm hoặc gửi cho toàn bộ hội đồng');
    const n = notify.send(ids, {
      type: 'recruit.schedule', title: `Lịch ${det.round_name || s.title}: ${svc.fmtDT(s.start_at)}${s.location ? `, ${s.location}` : ''}`,
      body: `${c.title}. ${det.candidates.length} ứng viên. ${s.note || ''}`.trim(), link: `/recruit/campaigns/${c.id}?tab=schedule`, entity: 'rc_campaign', entityId: c.id, actorId: req.user.id, includeActor: true,
    });
    db.update('rc_schedules', s.id, { council_notified_at: T() });
    audit.log(req, 'recruit.schedule.notify', 'rc_campaign', c.id, `Thông báo lịch ${s.title} cho ${n} thành viên hội đồng`);
    res.json({ sent: n });
  }));
  r.post('/schedules/:sid/invite', ah(async (req, res) => {
    const { s, c, a } = loadSched(req); needManageCand(a); notLocked(c);
    if (!ctx.mail || !ctx.mail.isConfigured()) throw badRequest('Chưa cấu hình máy chủ thư (SMTP). Quản trị hệ thống cấu hình tại Quản trị, mục Thư điện tử.');
    const det = schedDetail(s);
    const only = Array.isArray((req.body || {}).candidate_ids) ? new Set(req.body.candidate_ids.map(Number)) : null;
    let sent = 0; let skipped = 0;
    for (const sc of det.candidates) {
      if (only && !only.has(sc.candidate_id)) continue;
      const x = svc.getCandidate(sc.candidate_id);
      const ok = svc.mailCandidate('invite', c, x, {
        vong: det.round_name || s.title, thoi_gian: svc.fmtDT(sc.slot_at || s.start_at), dia_diem: s.location || '',
      });
      db.run('UPDATE rc_schedule_candidates SET invite_status = ?, invited_at = ? WHERE schedule_id = ? AND candidate_id = ?', ok ? 'sent' : 'skipped', ok ? T() : null, s.id, sc.candidate_id);
      if (ok) sent++; else skipped++;
    }
    db.update('rc_schedules', s.id, { invited_at: T() });
    svc.hist(c.id, null, req.user.id, 'invite', `gửi thư mời ${det.round_name || s.title}: ${sent} thư`);
    audit.log(req, 'recruit.schedule.invite', 'rc_campaign', c.id, `Gửi ${sent} thư mời (${skipped} hồ sơ không có email) cho lịch ${s.title}`);
    res.json({ sent, skipped });
  }));
  r.get('/scoring/mine', (req, res) => {
    const pending = svc.pendingSheets(req.user.id);
    const done = db.all(`SELECT s.id, s.candidate_id, s.round_id, s.total, s.status, s.submitted_at, s.updated_at, x.full_name, r.name AS round_name, k.id AS campaign_id, k.title AS campaign_title
                         FROM rc_scores s JOIN rc_candidates x ON x.id = s.candidate_id JOIN rc_rounds r ON r.id = s.round_id JOIN rc_campaigns k ON k.id = x.campaign_id
                         WHERE s.grader_id = ? AND k.deleted_at IS NULL AND EXISTS (SELECT 1 FROM rc_council c WHERE c.campaign_id = k.id AND c.user_id = s.grader_id)
                         ORDER BY s.updated_at DESC LIMIT 300`, req.user.id);
    res.json({ pending, sheets: done });
  });

  // ------------------------------------------------------------------ XÁC ĐỊNH TRÚNG TUYỂN, THÔNG BÁO KẾT QUẢ
  r.post('/campaigns/:id/finalize', ah(async (req, res) => {
    const { c, a } = loadCampaign(req); needManageCand(a);
    if (!['open', 'in_progress', 'finalized'].includes(c.status)) throw badRequest('Đợt không ở giai đoạn xác định kết quả');
    const summary = svc.finalize(c, req.user.id);
    audit.log(req, 'recruit.finalize', 'rc_campaign', c.id, `Xác định kết quả đợt ${c.title}`, { summary });
    res.json({ summary });
  }));
  r.get('/campaigns/:id/result', (req, res) => {
    const { c, a } = loadCampaign(req); needCand(a);
    const fr = svc.finalRound(c.id);
    const published = resultsPublished(c);
    const positions = svc.positionsOf(c.id).map((p) => ({
      ...p,
      candidates: db.all(`SELECT * FROM rc_candidates WHERE campaign_id = ? AND cpos_id = ? AND deleted_at IS NULL
                          ORDER BY CASE WHEN rank_no IS NULL THEN 1 ELSE 0 END, rank_no, CASE result WHEN 'passed' THEN 0 WHEN 'tie' THEN 1 ELSE 2 END, full_name`, c.id, p.id)
        .map((x) => ({ ...candidateView(x, a), round_results: svc.rounds(c.id).map((rd) => ({ round_id: rd.id, ...(roundResultFor(svc.resultOf(x.id, rd.id), a.allSheets, published) || {}) })) })),
    }));
    res.json({
      campaign: { ...c, method_label: svc.METHODS[c.method], status_label: svc.CAMPAIGN_STATUS[c.status] }, final_round: fr, rounds: svc.rounds(c.id), positions, council: svc.council(c.id), access: a,
      use_priority: c.method !== 'hdld' || svc.cfg().priority_for_hdld, priorities: svc.priorities(),
    });
  });
  r.post('/candidates/:cid/decide', ah(async (req, res) => {
    const { x, c, a } = loadCandidate(req); needManageCand(a);
    if (c.status !== 'finalized') throw badRequest('Chỉ quyết định khi đợt ở trạng thái đã xác định kết quả');
    if (x.result !== 'tie') throw badRequest('Chỉ áp dụng cho ứng viên đồng điểm');
    const d = validate(req.body, { result: { type: 'enum', values: ['passed', 'not_passed'], required: true, label: 'Kết quả' }, note: { type: 'string', required: true, max: 1000, label: 'Căn cứ quyết định' } });
    db.update('rc_candidates', x.id, { result: d.result, result_note: `Người đứng đầu quyết định: ${d.note}`, updated_at: T() });
    svc.hist(c.id, x.id, req.user.id, 'decide', `quyết định ${svc.RESULT[d.result].toLowerCase()} (đồng điểm)`);
    audit.log(req, 'recruit.decide', 'rc_candidate', x.id, `Quyết định kết quả ứng viên đồng điểm #${x.id}: ${svc.RESULT[d.result]}`);
    res.json({ ok: true });
  }));
  r.post('/campaigns/:id/announce', ah(async (req, res) => {
    const { c, a } = loadCampaign(req); needManageCand(a);
    if (c.status !== 'finalized') throw badRequest('Xác định kết quả trước khi thông báo');
    const ties = db.value(`SELECT COUNT(*) FROM rc_candidates WHERE campaign_id = ? AND deleted_at IS NULL AND result = 'tie'`, c.id);
    if (ties) throw badRequest(`Còn ${ties} ứng viên đồng điểm chưa được người đứng đầu quyết định`);
    const d = validate(req.body, { send_email: { type: 'bool' }, result_decision_no: { type: 'string', max: 100, label: 'Số quyết định công nhận kết quả' } });
    let mailed = 0;
    if (d.send_email) {
      if (!ctx.mail || !ctx.mail.isConfigured()) throw badRequest('Chưa cấu hình máy chủ thư (SMTP); bỏ chọn gửi email hoặc cấu hình trước');
      const list = db.all(`SELECT * FROM rc_candidates WHERE campaign_id = ? AND deleted_at IS NULL AND anonymized_at IS NULL AND (result IS NOT NULL OR status = 'rejected')`, c.id);
      for (const x of list) if (svc.mailCandidate(x.result === 'passed' ? 'result_pass' : 'result_fail', c, x)) mailed++;
    }
    db.update('rc_campaigns', c.id, { status: 'announced', announced_at: T(), announced_by: req.user.id, result_decision_no: d.result_decision_no || c.result_decision_no || null, updated_at: T() });
    const passed = db.value(`SELECT COUNT(*) FROM rc_candidates WHERE campaign_id = ? AND deleted_at IS NULL AND result = 'passed'`, c.id);
    notify.send([...svc.council(c.id).map((m) => m.user_id), ...rbac.usersWithPerm(svc.PERM.manage, { exact: true })], {
      type: 'recruit.result', title: `Đã thông báo kết quả ${c.title}: ${passed} người trúng tuyển`, link: `/recruit/campaigns/${c.id}?tab=result`, entity: 'rc_campaign', entityId: c.id, actorId: req.user.id,
    });
    ctx.events.emit('recruit.result.announced', { id: c.id, type: 'rc_campaign', title: c.title, actor_id: req.user.id, passed });
    svc.hist(c.id, null, req.user.id, 'announce', `thông báo kết quả${mailed ? `, gửi ${mailed} email` : ''}`);
    audit.log(req, 'recruit.announce', 'rc_campaign', c.id, `Thông báo kết quả đợt ${c.title}: ${passed} trúng tuyển, ${mailed} email`);
    res.json({ ok: true, mailed, passed });
  }));

  // ------------------------------------------------------------------ CHUYỂN NGƯỜI TRÚNG TUYỂN
  r.get('/onboarding-templates', (req, res) => res.json(svc.onboardingTemplates()));
  r.get('/candidates/:cid/transfer', (req, res) => {
    const { x, c, a } = loadCandidate(req); needManageCand(a);
    const pos = x.cpos_id ? db.get('SELECT * FROM rc_campaign_positions WHERE id = ?', x.cpos_id) : null;
    res.json({
      suggested_username: svc.suggestUsername(x.full_name), department_id: pos ? pos.department_id : null, title: pos ? pos.position_name : null,
      staff_type: c.method === 'hdld' ? 'hdld' : 'vien_chuc', templates: svc.onboardingTemplates(), has_hrm: svc.tableExists('hrm_profiles'),
      can_create_account: rbac.can(req.user, 'admin.users.manage'),
      existing: db.all(`SELECT id, username, full_name FROM users WHERE deleted_at IS NULL AND ((email IS NOT NULL AND lower(email) = lower(?)) OR full_name = ?) LIMIT 5`, x.email || '', x.full_name),
    });
  });
  r.post('/candidates/:cid/transfer', ah(async (req, res) => {
    const { x, c, a } = loadCandidate(req); needManageCand(a);
    if (!['announced', 'closed'].includes(c.status)) throw badRequest('Chỉ chuyển người trúng tuyển sau khi đã thông báo kết quả');
    if (x.result !== 'passed') throw badRequest('Ứng viên không trúng tuyển');
    if (x.hired_user_id) throw badRequest('Ứng viên đã được chuyển thành nhân sự');
    const d = validate(req.body, {
      existing_user_id: { type: 'int' },
      username: { type: 'string', max: 50, pattern: /^[a-zA-Z0-9_.-]{3,50}$/, label: 'Tên đăng nhập' },
      department_id: { type: 'int', label: 'Phòng' }, title: { type: 'string', max: 200, label: 'Chức vụ, vị trí' },
      joined_at: { type: 'date', required: true, label: 'Ngày vào làm' }, staff_type: { type: 'enum', values: ['vien_chuc', 'hdld', 'hd111'], label: 'Loại nhân sự' },
      create_profile: { type: 'bool' }, onboarding_template_id: { type: 'int' },
    });
    const pos = x.cpos_id ? db.get('SELECT * FROM rc_campaign_positions WHERE id = ?', x.cpos_id) : null;
    let uid = d.existing_user_id || null;
    let password = null; let username = null;
    if (!uid) {
      if (!rbac.can(req.user, 'admin.users.manage')) throw forbidden('Tạo tài khoản cần thêm quyền quản lý tài khoản (admin.users.manage)');
      if (!d.username) throw badRequest('Nhập tên đăng nhập');
      if (db.get('SELECT 1 FROM users WHERE lower(username) = lower(?)', d.username)) throw conflict('Tên đăng nhập đã tồn tại');
    } else if (!db.get('SELECT 1 FROM users WHERE id = ? AND deleted_at IS NULL', uid)) throw badRequest('Tài khoản liên kết không tồn tại');
    if (d.department_id && !db.get('SELECT 1 FROM departments WHERE id = ? AND deleted_at IS NULL', d.department_id)) throw badRequest('Phòng không tồn tại');
    let profileVia = null; let onboardingId = null; let onboardingNote = null;
    db.tx(() => {
      if (!uid) {
        password = svc.tempPassword();
        username = d.username;
        uid = db.insert('users', {
          username, full_name: x.full_name, email: x.email || null, phone: x.phone || null, gender: x.gender || null, birth_date: x.birth_date || null,
          department_id: d.department_id || (pos && pos.department_id) || null, title: d.title || (pos && pos.position_name) || null, joined_at: d.joined_at,
          job_group: 'professional', password_hash: auth.hashPassword(password), status: 'active', must_change_password: 1, created_at: T(), updated_at: T(),
        });
        const staff = db.get(`SELECT id FROM roles WHERE code = 'staff'`);
        if (staff) db.run('INSERT OR IGNORE INTO user_roles (user_id, role_id) VALUES (?, ?)', uid, staff.id);
      }
      if (d.create_profile !== 0) {
        profileVia = svc.writeHrmProfile(uid, {
          education_level: x.education_level, major: x.major, job_position: (pos && pos.position_name) || d.title, job_position_id: (pos && pos.position_ref) || undefined, recruited_at: d.joined_at,
          staff_type: d.staff_type || (c.method === 'hdld' ? 'hdld' : 'vien_chuc'),
          note: `Trúng tuyển ${c.title}${c.result_decision_no ? ` (Quyết định ${c.result_decision_no})` : ''}`,
        }, req.user.id);
      }
      db.update('rc_candidates', x.id, { hired_user_id: uid, transferred_at: T(), transferred_by: req.user.id, updated_at: T() });
    });
    if (d.onboarding_template_id) {
      try { onboardingId = svc.startOnboarding(req.user, uid, d.onboarding_template_id, d.joined_at, `Người trúng tuyển ${c.title}`); if (!onboardingId) onboardingNote = 'Không khởi tạo được quy trình hội nhập (module Hội nhập chưa sẵn sàng hoặc nhân sự đã có quy trình đang mở)'; } catch (e) { onboardingNote = `Không khởi tạo được quy trình hội nhập: ${e.message}`; }
      if (onboardingId) db.update('rc_candidates', x.id, { onboarding_id: onboardingId });
    }
    ctx.events.emit('recruit.hired', { id: x.id, type: 'rc_candidate', title: c.title, actor_id: req.user.id, user_id: uid });
    svc.hist(c.id, x.id, req.user.id, 'transfer', `chuyển thành nhân sự${username ? `, tạo tài khoản ${username}` : ''}${profileVia ? ', lập hồ sơ nhân sự' : ''}${onboardingId ? ', khởi tạo hội nhập' : ''}`);
    audit.log(req, 'recruit.transfer', 'rc_candidate', x.id, `Chuyển người trúng tuyển #${x.id} thành nhân sự${username ? ` (tạo tài khoản ${username})` : ` (liên kết tài khoản #${uid})`}`, { user_id: uid, profile: profileVia, onboarding_id: onboardingId });
    res.json({ user_id: uid, username, password, profile: profileVia, onboarding_id: onboardingId, onboarding_note: onboardingNote });
  }));
}

module.exports = { buildCampaignRoutes };
