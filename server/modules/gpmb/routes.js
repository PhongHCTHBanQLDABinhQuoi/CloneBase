'use strict';
/**
 * API module BỒI THƯỜNG – GPMB (mount /api/gpmb): hồ sơ hộ, tổ chức bị ảnh hưởng theo dự án; tiến trình theo bước;
 * liên kết phiếu quy trình bồi thường; phương án, chi trả, tái định cư, bàn giao mặt bằng, cưỡng chế; tệp hồ sơ;
 * nhập danh sách từ Excel (xem trước, kiểm trùng tờ/thửa); báo cáo tiến độ GPMB; cấu hình danh mục.
 *
 * Quy tắc dữ liệu người dân: nhật ký chỉ ghi mã hồ sơ, sự kiện chỉ mang mã hồ sơ, thông báo không kèm tên/CCCD/điện thoại,
 * không tham gia tìm kiếm toàn cục. Tệp đính kèm gắn qua API riêng (nhật ký không ghi tên tệp).
 */
const { ah, validate, badRequest, forbidden, notFound, conflict, toInt, now, today, unaccent, sendCsv } = require('../../core/http');
const { readXlsx, buildXlsx } = require('../../lib/xlsx');
const C = require('./catalogs');

const MONEY = { type: 'int', min: 0, max: 1e15 };
const AREA = { type: 'number', min: 0, max: 1e9 };

function buildRoutes(r, ctx, svc) {
  const { db, audit, notify, settings } = ctx;
  const need = (ok, msg) => { if (!ok) throw forbidden(msg); };
  const idOf = (v, label) => { const n = toInt(v); if (!n || n < 1) throw notFound(`Không tìm thấy ${label}`); return n; };
  const viewGuard = (req) => need(svc.canView(req.user), 'Bạn không có quyền xem hồ sơ bồi thường, GPMB');
  const caseOr404 = (id) => { const c = svc.getCase(id); if (!c) throw notFound('Không tìm thấy hồ sơ'); return c; };
  const ipm = () => ctx.ipmService || null;
  const projectInfo = (pid) => { const s = ipm(); return s ? s.get(pid) : null; };
  const emitUpdated = (c, action, user) => {
    ctx.events.emit('gpmb.case.updated', { id: c.id, type: 'gpmb.case', title: c.code, code: c.code, action, actor_id: user ? user.id : null });
  };
  const logCase = (req, action, c, what, fields) => audit.log(req, `gpmb.${action}`, 'gpmb_case', c.id, `${what} hồ sơ ${c.code}`, fields ? { fields } : undefined);

  // ================================================================== META
  r.get('/meta', (req, res) => {
    viewGuard(req);
    const projects = ipm() ? ipm().list({}) : [];
    res.json({
      perms: svc.permsOf(req.user), catalogs: svc.cat.all(), options: svc.cat.options(), teams: svc.teams(), projects,
      kinds: C.CASE_KINDS, statuses: C.CASE_STATUS, recover_kinds: C.RECOVER_KINDS, milestones: C.MILESTONES,
      has_workflow: !!ctx.workflowService, has_ipm: !!ipm(), today: today(),
    });
  });

  // ================================================================== HỒ SƠ
  const caseSchema = {
    project_id: { type: 'int', required: true, label: 'Dự án' },
    code: { type: 'string', max: 40, label: 'Mã hồ sơ' },
    kind: { type: 'enum', values: Object.keys(C.CASE_KINDS), label: 'Loại đối tượng' },
    house_no: { type: 'string', max: 50, label: 'Số nhà' },
    street: { type: 'string', max: 200, label: 'Tên đường' },
    quarter: { type: 'string', max: 50, label: 'Khu phố' },
    ward: { type: 'string', max: 50, label: 'Phường' },
    map_sheet: { type: 'string', max: 20, label: 'Số tờ' },
    parcel_no: { type: 'string', max: 20, label: 'Số thửa' },
    land_type: { type: 'string', max: 50, label: 'Loại đất' },
    parcel_area: { ...AREA, label: 'Diện tích thửa' },
    recover_kind: { type: 'enum', values: Object.keys(C.RECOVER_KINDS), label: 'Hình thức thu hồi' },
    recover_area: { ...AREA, label: 'Diện tích thu hồi' },
    legal_status: { type: 'string', max: 50, label: 'Tình trạng pháp lý' },
    assets: { type: 'array', label: 'Tài sản trên đất' },
    assets_note: { type: 'string', max: 2000, label: 'Mô tả tài sản' },
    team_dept_id: { type: 'int', label: 'Tổ phụ trách' },
    officer_id: { type: 'int', label: 'Cán bộ phụ trách' },
    status: { type: 'enum', values: Object.keys(C.CASE_STATUS), label: 'Trạng thái' },
    issue_type: { type: 'string', max: 30, label: 'Loại vướng mắc' },
    issue_note: { type: 'string', max: 3000, label: 'Nội dung vướng mắc' },
    note: { type: 'string', max: 3000, label: 'Ghi chú' },
    // Tái định cư
    tdc_form: { type: 'string', max: 30, label: 'Hình thức tái định cư' },
    tdc_wish1: { type: 'string', max: 300, label: 'Nguyện vọng 1' },
    tdc_wish2: { type: 'string', max: 300, label: 'Nguyện vọng 2' },
    tdc_wish3: { type: 'string', max: 300, label: 'Nguyện vọng 3' },
    tdc_status: { type: 'string', max: 30, label: 'Trạng thái tái định cư' },
    tdc_decision_no: { type: 'string', max: 100, label: 'Số QĐ bố trí tái định cư' },
    tdc_decision_date: { type: 'date', label: 'Ngày QĐ bố trí tái định cư' },
    tdc_handover_date: { type: 'date', label: 'Ngày bàn giao tái định cư' },
    tdc_note: { type: 'string', max: 2000, label: 'Ghi chú tái định cư' },
    // Bàn giao mặt bằng
    handover_status: { type: 'string', max: 30, label: 'Trạng thái bàn giao mặt bằng' },
    handover_date: { type: 'date', label: 'Ngày bàn giao mặt bằng' },
    handover_record_no: { type: 'string', max: 100, label: 'Số biên bản bàn giao' },
    handover_area: { ...AREA, label: 'Diện tích đã bàn giao' },
    handover_note: { type: 'string', max: 2000, label: 'Ghi chú bàn giao' },
    // Cưỡng chế
    enforce: { type: 'bool' },
    enforce_decision_no: { type: 'string', max: 100, label: 'Số QĐ cưỡng chế' },
    enforce_decision_date: { type: 'date', label: 'Ngày QĐ cưỡng chế' },
    enforce_date: { type: 'date', label: 'Ngày thực hiện cưỡng chế' },
    enforce_note: { type: 'string', max: 2000, label: 'Ghi chú cưỡng chế' },
  };
  const ownerSchema = {
    full_name: { type: 'string', required: true, max: 200, label: 'Họ tên, tên tổ chức' },
    role: { type: 'string', max: 30, label: 'Vai trò' },
    id_number: { type: 'string', max: 20, pattern: /^[0-9A-Za-z]{6,20}$/, label: 'Số CCCD, giấy tờ' },
    phone: { type: 'string', max: 20, pattern: /^[0-9+ .()-]{6,20}$/, label: 'Số điện thoại' },
    address: { type: 'string', max: 300, label: 'Địa chỉ liên hệ' },
  };
  function cleanOwners(list) {
    if (!Array.isArray(list)) throw badRequest('Danh sách chủ sử dụng không hợp lệ');
    if (list.length > 30) throw badRequest('Tối đa 30 người sử dụng đất trên một hồ sơ');
    return list.map((o, i) => {
      try { return validate(o, ownerSchema); } catch (e) { throw badRequest(`Người thứ ${i + 1}: ${e.message}`); }
    });
  }
  function checkCase(data, cur = {}) {
    const pid = data.project_id || cur.project_id;
    if (data.project_id !== undefined && ipm() && !ipm().exists(data.project_id)) throw badRequest('Dự án không tồn tại');
    if (data.team_dept_id && !db.get('SELECT 1 FROM departments WHERE id = ? AND deleted_at IS NULL', data.team_dept_id)) throw badRequest('Tổ phụ trách không tồn tại');
    if (data.officer_id && !db.get('SELECT 1 FROM users WHERE id = ? AND deleted_at IS NULL', data.officer_id)) throw badRequest('Cán bộ phụ trách không tồn tại');
    if (data.assets !== undefined) data.assets = JSON.stringify([...new Set((data.assets || []).map(String).filter(Boolean))].slice(0, 30));
    const ra = data.recover_area !== undefined ? data.recover_area : cur.recover_area;
    const pa = data.parcel_area !== undefined ? data.parcel_area : cur.parcel_area;
    if (ra && pa && ra > pa + 0.0001) throw badRequest('Diện tích thu hồi không được lớn hơn diện tích thửa');
    if (data.code !== undefined && data.code) {
      const taken = db.all('SELECT code FROM gpmb_cases WHERE deleted_at IS NULL AND project_id = ? AND id <> ?', pid, cur.id || 0)
        .some((x) => String(x.code).trim().toLowerCase() === String(data.code).trim().toLowerCase());
      if (taken) throw conflict(`Mã hồ sơ ${data.code} đã có trong dự án`);
    }
    return data;
  }
  /** Hồ sơ khác cùng dự án trùng tờ/thửa. */
  function dupParcel(pid, sheet, parcel, exceptId = 0) {
    if (!sheet || !parcel) return [];
    return db.all(`SELECT id, code FROM gpmb_cases WHERE deleted_at IS NULL AND project_id = ? AND lower(trim(map_sheet)) = lower(trim(?))
                   AND lower(trim(parcel_no)) = lower(trim(?)) AND id <> ?`, pid, sheet, parcel, exceptId);
  }
  function nextCode(pid) {
    const p = projectInfo(pid);
    const prefix = `${(p && p.code) || 'HS'}-`;
    const rows = db.all('SELECT code FROM gpmb_cases WHERE project_id = ? AND code LIKE ?', pid, `${prefix}%`);
    let max = 0;
    for (const x of rows) { const n = parseInt(String(x.code).slice(prefix.length), 10); if (Number.isInteger(n) && n > max) max = n; }
    return `${prefix}${String(max + 1).padStart(4, '0')}`;
  }
  function saveOwners(caseId, owners) {
    db.run('DELETE FROM gpmb_owners WHERE case_id = ?', caseId);
    owners.forEach((o, i) => db.insert('gpmb_owners', { case_id: caseId, full_name: o.full_name, role: o.role || 'owner', id_number: o.id_number || null, phone: o.phone || null, address: o.address || null, sort_order: i }));
  }
  const teamName = (id) => (id ? (db.get('SELECT name FROM departments WHERE id = ?', id) || {}).name || '' : '');
  const userName = (id) => (id ? (db.get('SELECT full_name FROM users WHERE id = ?', id) || {}).full_name || '' : '');

  function listRows(user, q) {
    const where = ['c.deleted_at IS NULL']; const params = [];
    if (toInt(q.project_id)) { where.push('c.project_id = ?'); params.push(toInt(q.project_id)); }
    if (q.team === 'mine') {
      const mine = svc.userTeams(user);
      if (mine.length) { where.push(`c.team_dept_id IN (${mine.map(() => '?').join(',')})`); params.push(...mine); }
    } else if (q.team === 'none') where.push('c.team_dept_id IS NULL');
    else if (toInt(q.team)) { where.push('c.team_dept_id = ?'); params.push(toInt(q.team)); }
    if (C.CASE_STATUS[q.status]) { where.push('c.status = ?'); params.push(q.status); }
    if (q.officer === 'me') { where.push('c.officer_id = ?'); params.push(user.id); }
    const qs = String(q.q || '').trim();
    if (qs) {
      // Ô tìm KHÔNG được thành máy dò trường đã che (khớp search_clause bản Rust): ai xem được danh sách cũng tìm theo
      // mã hồ sơ + tờ/thửa; vế tìm theo tên đường, số nhà, họ tên chủ sử dụng chỉ áp cho hồ sơ mà người gọi được xem
      // thông tin người dân (gpmb.manage trong phạm vi Tổ).
      const s = `%${qs}%`;
      const scope = svc.piiScopeSql(user, 'c');
      where.push(`(c.code LIKE ? OR (c.map_sheet || '/' || c.parcel_no) LIKE ?${scope
        ? ` OR (${scope.where} AND (c.street LIKE ? OR c.house_no LIKE ? OR EXISTS (SELECT 1 FROM gpmb_owners o WHERE o.case_id = c.id AND o.full_name LIKE ?)))`
        : ''})`);
      params.push(s, s);
      if (scope) params.push(...scope.params, s, s, s);
    }
    let rows = db.all(`SELECT c.* FROM gpmb_cases c WHERE ${where.join(' AND ')} ORDER BY c.project_id, c.code`, ...params);
    const ids = rows.map((c) => c.id);
    const sm = svc.stepMap(ids); const pm = svc.paidMap(ids);
    const list = svc.steps();
    rows = rows.map((c) => ({ c, pr: svc.progressOf(c, sm.get(c.id) || {}, list, (pm.get(c.id) || {}).amount || 0), paid: (pm.get(c.id) || {}).amount || 0 }));
    if (q.milestone && C.MILESTONES[String(q.milestone).replace(/^!/, '')]) {
      const neg = String(q.milestone).startsWith('!'); const k = String(q.milestone).replace(/^!/, '');
      rows = rows.filter((x) => (neg ? !x.pr.milestones[k] : !!x.pr.milestones[k]));
    }
    if (q.step) rows = rows.filter((x) => (q.step === '_none' ? !x.pr.last_step : x.pr.last_step && x.pr.last_step.code === q.step));
    if (q.overdue === '1') rows = rows.filter((x) => svc.paymentOverdue(x.c, x.paid));
    return rows;
  }
  function decorateListItem(user, { c, pr, paid }, owners) {
    const p = projectInfo(c.project_id);
    // stripSensitive (khớp bản Rust): họ tên chủ sử dụng + địa chỉ chỉ trả cho cán bộ trong phạm vi Tổ; người khác nhận chuỗi rỗng.
    const pii = svc.canPII(user, c);
    return {
      id: c.id, code: c.code, project_id: c.project_id, project_code: p ? p.code : '', kind: c.kind, kind_name: C.CASE_KINDS[c.kind] || '',
      owners_text: pii ? (owners || []).map((o) => o.full_name).join('; ') : '', address: pii ? svc.addressOf(c) : '', map_sheet: c.map_sheet, parcel_no: c.parcel_no,
      land_type_name: svc.cat.nameOf('land_types', c.land_type), recover_kind: c.recover_kind, recover_area: c.recover_area,
      team_dept_id: c.team_dept_id, team_name: teamName(c.team_dept_id), officer_id: c.officer_id, officer_name: userName(c.officer_id),
      status: c.status, status_name: C.CASE_STATUS[c.status] || c.status, issue_type_name: c.status === 'blocked' ? svc.cat.nameOf('issue_types', c.issue_type) : '',
      last_step: pr.last_step, next_step: pr.next_step, pct: pr.pct, milestones: pr.milestones, overdue_payment: svc.paymentOverdue(c, paid),
      can_edit: svc.canEdit(user, c), pii_hidden: !pii,
    };
  }
  r.get('/cases', (req, res) => {
    viewGuard(req);
    const rows = listRows(req.user, req.query);
    const size = Math.min(500, Math.max(10, toInt(req.query.size) || 50));
    const page = Math.max(1, toInt(req.query.page) || 1);
    const slice = rows.slice((page - 1) * size, page * size);
    const om = svc.ownersOf(slice.map((x) => x.c.id));
    res.json({ total: rows.length, page, size, items: slice.map((x) => decorateListItem(req.user, x, om.get(x.c.id))) });
  });

  r.post('/cases', ah(async (req, res) => {
    need(svc.canManageAny(req.user), 'Chỉ cán bộ bồi thường (quyền gpmb.manage) được thêm hồ sơ');
    const body = req.body || {};
    const data = checkCase(validate(body, caseSchema));
    const owners = cleanOwners(body.owners || []);
    if (!owners.length) throw badRequest('Cần nhập ít nhất một chủ sử dụng');
    // Cán bộ thuộc Tổ: hồ sơ mặc định thuộc Tổ mình; không tạo hồ sơ cho Tổ khác khi đang giới hạn theo Tổ
    const mine = svc.userTeams(req.user);
    if (!data.team_dept_id && mine.length === 1) data.team_dept_id = mine[0];
    const dups = dupParcel(data.project_id, data.map_sheet, data.parcel_no);
    if (dups.length && !body.allow_duplicate_parcel) {
      throw Object.assign(conflict(`Tờ ${data.map_sheet}, thửa ${data.parcel_no} đã có trong hồ sơ ${dups.map((d) => d.code).join(', ')} của dự án`), { details: { code: 'DUP_PARCEL', cases: dups.map((d) => d.code) } });
    }
    if (!data.code) data.code = nextCode(data.project_id);
    const t = now();
    const id = db.tx(() => {
      const cid = db.insert('gpmb_cases', { kind: 'household', status: 'open', assets: '[]', ...data, enforce: data.enforce || 0, created_by: req.user.id, created_at: t, updated_at: t });
      saveOwners(cid, owners);
      return cid;
    });
    const c = svc.getCase(id);
    logCase(req, 'case.create', c, 'Thêm');
    emitUpdated(c, 'created', req.user);
    if (c.officer_id && c.officer_id !== req.user.id) {
      const p = projectInfo(c.project_id);
      notify.send([c.officer_id], { type: 'gpmb.assigned', title: `Bạn được giao phụ trách hồ sơ bồi thường ${c.code}${p ? ` (dự án ${p.code})` : ''}`, link: `/gpmb/cases/${c.id}`, entity: 'gpmb_case', entityId: c.id, actorId: req.user.id });
    }
    res.json({ id, code: c.code });
  }));

  r.get('/cases/:id', (req, res) => {
    viewGuard(req);
    const c = caseOr404(idOf(req.params.id, 'hồ sơ'));
    const u = req.user;
    const pii = svc.canPII(u, c); const moneyOk = svc.canMoney(u, c);
    // stripSensitive (khớp bản Rust): thiếu quyền → không tên, không CCCD/điện thoại/địa chỉ; chỉ nhãn thứ tự + cờ có/không.
    const owners = db.all('SELECT * FROM gpmb_owners WHERE case_id = ? ORDER BY sort_order, id', c.id).map((o, i) => svc.ownerForViewer(o, i, pii));
    const done = {}; const notes = {};
    for (const s of db.all('SELECT * FROM gpmb_case_steps WHERE case_id = ?', c.id)) { if (s.done_date) done[s.step_key] = s.done_date; if (s.note) notes[s.step_key] = s.note; }
    const payments = moneyOk ? db.all('SELECT p.*, u.full_name AS created_by_name FROM gpmb_payments p LEFT JOIN users u ON u.id = p.created_by WHERE p.case_id = ? AND p.deleted_at IS NULL ORDER BY p.pay_date, p.id', c.id) : null;
    const paid = payments ? payments.reduce((t, x) => t + (x.amount || 0), 0) : ((svc.paidMap([c.id]).get(c.id) || {}).amount || 0);
    const pr = svc.progressOf(c, done, svc.steps(), paid);
    const p = projectInfo(c.project_id);
    // KHÔNG sao nguyên hàng CSDL cho người thiếu quyền: svc.caseForViewer dựng theo danh sách cột cho phép (số nhà, tên đường,
    // mọi ô ghi chú tự do → null; comp_*, plan_note theo moneyOk). Đủ quyền → nguyên hàng như trước.
    const out = {
      ...svc.caseForViewer(c, pii, moneyOk), assets: (() => { try { return JSON.parse(c.assets || '[]'); } catch { return []; } })(),
      project: p, address: pii ? svc.addressOf(c) : '', kind_name: C.CASE_KINDS[c.kind] || '', status_name: C.CASE_STATUS[c.status] || c.status,
      land_type_name: svc.cat.nameOf('land_types', c.land_type), legal_status_name: svc.cat.nameOf('legal_statuses', c.legal_status),
      quarter_name: svc.cat.nameOf('quarters', c.quarter), ward_name: svc.cat.nameOf('wards', c.ward),
      tdc_form_name: svc.cat.nameOf('tdc_forms', c.tdc_form), tdc_status_name: svc.cat.nameOf('tdc_statuses', c.tdc_status),
      handover_status_name: svc.cat.nameOf('handover_statuses', c.handover_status), issue_type_name: svc.cat.nameOf('issue_types', c.issue_type),
      team_name: teamName(c.team_dept_id), officer_name: userName(c.officer_id), created_by_name: userName(c.created_by),
      // Ghi chú từng bước là ô tự do → chỉ trả khi pii; ngày hoàn thành thì ai xem được hồ sơ cũng thấy.
      owners, steps: svc.steps().map((s) => ({ ...s, done_date: done[s.code] || null, note: (pii && notes[s.code]) || null })), progress: pr,
      overdue_payment: svc.paymentOverdue(c, paid),
      perms: { edit: svc.canEdit(u, c), pii, money: moneyOk, pay: svc.canPay(u, c) },
    };
    if (moneyOk) { out.plan_total = svc.planTotal(c); out.payments = payments; out.paid_total = paid; out.remaining = out.plan_total - paid; }
    else out.money_hidden = true; // comp_*, plan_note đã thành null trong svc.caseForViewer
    if (!pii) out.owners_pii_hidden = true;
    // Liên kết phiếu quy trình bồi thường (đọc qua ctx.workflowService)
    if (c.workflow_job_id) {
      const ws = ctx.workflowService;
      const j = ws && ws.get ? ws.get(c.workflow_job_id) : null;
      if (j) {
        const can = ws.canView ? ws.canView(u, j) : false;
        const st = j.current_step_id && ws.getStep ? ws.getStep(j.current_step_id) : null;
        out.workflow = { id: j.id, code: j.code, counter_no: j.counter_no || null, status: j.status, step_name: st ? st.name : null, can_view: !!can, title: can ? j.title : null };
      } else out.workflow = { id: c.workflow_job_id, missing: true };
    }
    out.file_count = db.value("SELECT COUNT(*) FROM files WHERE entity = 'gpmb_case' AND entity_id = ? AND deleted_at IS NULL", c.id);
    res.json(out);
  });

  r.put('/cases/:id', ah(async (req, res) => {
    const c = caseOr404(idOf(req.params.id, 'hồ sơ'));
    need(svc.canEdit(req.user, c), 'Bạn không có quyền cập nhật hồ sơ này (ngoài phạm vi Tổ phụ trách hoặc chưa được cấp quyền)');
    const body = req.body || {};
    const data = checkCase(validate(body, caseSchema, { partial: true }), c);
    if (data.project_id && data.project_id !== c.project_id && !svc.canSettings(req.user)) throw forbidden('Chỉ cán bộ bồi thường được chuyển hồ sơ sang dự án khác');
    if (data.status === 'blocked' && !(data.issue_type || c.issue_type)) data.issue_type = 'KHAC';
    const owners = body.owners !== undefined ? cleanOwners(body.owners) : null;
    if (owners && !owners.length) throw badRequest('Cần ít nhất một chủ sử dụng');
    const sheet = data.map_sheet !== undefined ? data.map_sheet : c.map_sheet;
    const parcel = data.parcel_no !== undefined ? data.parcel_no : c.parcel_no;
    if ((data.map_sheet !== undefined || data.parcel_no !== undefined || data.project_id !== undefined) && !body.allow_duplicate_parcel) {
      const dups = dupParcel(data.project_id || c.project_id, sheet, parcel, c.id);
      if (dups.length) throw Object.assign(conflict(`Tờ ${sheet}, thửa ${parcel} đã có trong hồ sơ ${dups.map((d) => d.code).join(', ')}`), { details: { code: 'DUP_PARCEL', cases: dups.map((d) => d.code) } });
    }
    if (data.code === '') delete data.code;
    if (data.handover_date && !data.handover_status && !c.handover_status) data.handover_status = 'TB';
    db.tx(() => {
      db.update('gpmb_cases', c.id, { ...data, updated_at: now() });
      if (owners) saveOwners(c.id, owners);
    });
    const after = svc.getCase(c.id);
    logCase(req, 'case.update', after, 'Cập nhật', [...Object.keys(data), ...(owners ? ['owners'] : [])]);
    emitUpdated(after, 'updated', req.user);
    if (data.officer_id && data.officer_id !== c.officer_id && data.officer_id !== req.user.id) {
      const p = projectInfo(after.project_id);
      notify.send([data.officer_id], { type: 'gpmb.assigned', title: `Bạn được giao phụ trách hồ sơ bồi thường ${after.code}${p ? ` (dự án ${p.code})` : ''}`, link: `/gpmb/cases/${c.id}`, entity: 'gpmb_case', entityId: c.id, actorId: req.user.id });
    }
    res.json({ ok: true });
  }));

  r.delete('/cases/:id', ah(async (req, res) => {
    const c = caseOr404(idOf(req.params.id, 'hồ sơ'));
    need(svc.canEdit(req.user, c), 'Bạn không có quyền xóa hồ sơ này');
    if (db.value('SELECT COUNT(*) FROM gpmb_payments WHERE case_id = ? AND deleted_at IS NULL', c.id)) throw badRequest('Hồ sơ đã có chi trả — không xóa được. Chuyển trạng thái sang “Dừng, bảo lưu” nếu cần.');
    db.update('gpmb_cases', c.id, { deleted_at: now(), updated_at: now() });
    logCase(req, 'case.delete', c, 'Xóa');
    emitUpdated(c, 'deleted', req.user);
    res.json({ ok: true });
  }));

  // ---- Tiến trình theo bước
  r.put('/cases/:id/steps/:key', ah(async (req, res) => {
    const c = caseOr404(idOf(req.params.id, 'hồ sơ'));
    need(svc.canEdit(req.user, c), 'Bạn không có quyền cập nhật tiến trình hồ sơ này');
    const key = String(req.params.key);
    const step = svc.steps().find((s) => s.code === key);
    if (!step) throw notFound('Bước không có trong danh mục');
    const data = validate(req.body, { done_date: { type: 'date', label: 'Ngày hoàn thành' }, note: { type: 'string', max: 2000, label: 'Ghi chú' } });
    if (data.done_date && data.done_date > today()) throw badRequest('Ngày hoàn thành không được sau ngày hôm nay');
    db.run(`INSERT INTO gpmb_case_steps (case_id, step_key, done_date, note, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?)
            ON CONFLICT(case_id, step_key) DO UPDATE SET done_date = excluded.done_date, note = excluded.note, updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
    c.id, key, data.done_date || null, data.note || null, req.user.id, now());
    db.update('gpmb_cases', c.id, { updated_at: now() });
    logCase(req, 'case.step', c, `${data.done_date ? 'Hoàn thành' : 'Bỏ hoàn thành'} bước “${step.no ? `${step.no} ` : ''}${step.name}”,`);
    emitUpdated(c, 'step', req.user);
    res.json({ ok: true });
  }));

  // ---- Phương án bồi thường
  r.put('/cases/:id/plan', ah(async (req, res) => {
    const c = caseOr404(idOf(req.params.id, 'hồ sơ'));
    need(svc.canEdit(req.user, c), 'Bạn không có quyền cập nhật phương án của hồ sơ này');
    const data = validate(req.body, {
      comp_land: { ...MONEY, label: 'Bồi thường về đất' }, comp_assets: { ...MONEY, label: 'Bồi thường tài sản' },
      comp_support: { ...MONEY, label: 'Hỗ trợ' }, comp_bonus: { ...MONEY, label: 'Thưởng tiến độ' },
      plan_decision_no: { type: 'string', max: 100, label: 'Số quyết định phê duyệt phương án' },
      plan_decision_date: { type: 'date', label: 'Ngày quyết định phê duyệt' },
      plan_note: { type: 'string', max: 2000, label: 'Ghi chú phương án' },
    }, { partial: true });
    if (data.plan_decision_date && data.plan_decision_date > today()) throw badRequest('Ngày quyết định không được sau ngày hôm nay');
    db.update('gpmb_cases', c.id, { ...data, updated_at: now() });
    logCase(req, 'case.plan', c, 'Cập nhật phương án bồi thường', Object.keys(data));
    emitUpdated(c, 'plan', req.user);
    res.json({ ok: true });
  }));

  // ---- Chi trả từng lần
  r.post('/cases/:id/payments', ah(async (req, res) => {
    const c = caseOr404(idOf(req.params.id, 'hồ sơ'));
    need(svc.canPay(req.user, c), 'Bạn không có quyền ghi nhận chi trả');
    const data = validate(req.body, {
      pay_date: { type: 'date', required: true, label: 'Ngày chi trả' },
      amount: { type: 'int', required: true, min: 1, max: 1e15, label: 'Số tiền' },
      voucher_no: { type: 'string', max: 100, label: 'Số chứng từ' },
      content: { type: 'string', max: 1000, label: 'Nội dung' },
    });
    if (data.pay_date > today()) throw badRequest('Ngày chi trả không được sau ngày hôm nay');
    const plan = svc.planTotal(c);
    const paid = (svc.paidMap([c.id]).get(c.id) || {}).amount || 0;
    if (plan > 0 && paid + data.amount > plan) throw badRequest(`Tổng chi trả vượt giá trị phương án được duyệt (còn lại ${(plan - paid).toLocaleString('vi-VN')} đồng)`);
    const id = db.insert('gpmb_payments', { ...data, case_id: c.id, created_by: req.user.id, created_at: now() });
    db.update('gpmb_cases', c.id, { updated_at: now() });
    logCase(req, 'case.payment', c, 'Ghi nhận chi trả');
    emitUpdated(c, 'payment', req.user);
    res.json({ id });
  }));
  r.delete('/payments/:pid', ah(async (req, res) => {
    const p = db.get('SELECT * FROM gpmb_payments WHERE id = ? AND deleted_at IS NULL', idOf(req.params.pid, 'lần chi trả'));
    if (!p) throw notFound('Không tìm thấy lần chi trả');
    const c = caseOr404(p.case_id);
    need(svc.canPay(req.user, c), 'Bạn không có quyền xóa chi trả');
    db.update('gpmb_payments', p.id, { deleted_at: now() });
    logCase(req, 'case.payment_delete', c, 'Xóa một lần chi trả của');
    emitUpdated(c, 'payment', req.user);
    res.json({ ok: true });
  }));

  // ---- Liên kết phiếu quy trình bồi thường (không dựng lại bộ máy quy trình)
  r.get('/wf-jobs', (req, res) => {
    viewGuard(req);
    const ws = ctx.workflowService;
    if (!ws || typeof ws.visibleWhere !== 'function') return res.json([]);
    const v = ws.visibleWhere(req.user, 'j');
    const where = ['j.deleted_at IS NULL', v.where]; const params = [...v.params];
    if (req.query.all !== '1') where.push("(t.name LIKE '%bồi thường%' OR t.name LIKE '%Bồi thường%' OR t.code IN ('BTBQ','BTM2'))");
    if (req.query.q) { where.push('(j.code LIKE ? OR j.counter_no LIKE ? OR j.title LIKE ?)'); const s = `%${req.query.q}%`; params.push(s, s, s); }
    let rows = [];
    try {
      rows = db.all(`SELECT j.id, j.code, j.counter_no, j.title, j.status, j.current_step_id, t.name AS template_name FROM wf_jobs j
                     JOIN wf_templates t ON t.id = j.template_id WHERE ${where.join(' AND ')} ORDER BY j.id DESC LIMIT 40`, ...params);
    } catch (e) { rows = []; }
    const linked = new Map(db.all('SELECT workflow_job_id, code FROM gpmb_cases WHERE deleted_at IS NULL AND workflow_job_id IS NOT NULL').map((x) => [x.workflow_job_id, x.code]));
    res.json(rows.map((j) => {
      const st = j.current_step_id && ws.getStep ? ws.getStep(j.current_step_id) : null;
      return { id: j.id, code: j.code, counter_no: j.counter_no, title: j.title, status: j.status, template_name: j.template_name, step_name: st ? st.name : null, linked_case: linked.get(j.id) || null };
    }));
  });
  r.put('/cases/:id/workflow', ah(async (req, res) => {
    const c = caseOr404(idOf(req.params.id, 'hồ sơ'));
    need(svc.canEdit(req.user, c), 'Bạn không có quyền cập nhật hồ sơ này');
    const data = validate(req.body, { job_id: { type: 'int', label: 'Phiếu quy trình' } });
    if (data.job_id) {
      const ws = ctx.workflowService;
      if (!ws) throw badRequest('Hệ thống chưa có module Quy trình');
      const j = ws.get(data.job_id);
      if (!j) throw badRequest('Phiếu quy trình không tồn tại');
      if (!ws.canView(req.user, j)) throw forbidden('Bạn không xem được phiếu quy trình này');
    }
    db.update('gpmb_cases', c.id, { workflow_job_id: data.job_id || null, updated_at: now() });
    logCase(req, 'case.workflow', c, data.job_id ? 'Liên kết phiếu quy trình với' : 'Bỏ liên kết phiếu quy trình của');
    emitUpdated(c, 'workflow', req.user);
    res.json({ ok: true });
  }));

  // ---- Tệp hồ sơ (gắn qua API riêng: nhật ký không ghi tên tệp có thể chứa tên người dân)
  r.post('/cases/:id/files', ah(async (req, res) => {
    const c = caseOr404(idOf(req.params.id, 'hồ sơ'));
    need(svc.canEdit(req.user, c), 'Bạn không có quyền đính kèm tệp vào hồ sơ này');
    const ids = (Array.isArray((req.body || {}).file_ids) ? req.body.file_ids : []).map(Number).filter((n) => Number.isInteger(n) && n > 0).slice(0, 50);
    if (!ids.length) throw badRequest('Chưa chọn tệp');
    const n = ctx.files.attach(req.user, ids, 'gpmb_case', c.id);
    logCase(req, 'case.files', c, `Đính kèm ${n} tệp vào`);
    res.json({ attached: n });
  }));
  r.delete('/cases/:id/files/:fid', ah(async (req, res) => {
    const c = caseOr404(idOf(req.params.id, 'hồ sơ'));
    need(svc.canEdit(req.user, c), 'Bạn không có quyền xóa tệp của hồ sơ này');
    const f = db.get("SELECT * FROM files WHERE id = ? AND entity = 'gpmb_case' AND entity_id = ? AND deleted_at IS NULL", idOf(req.params.fid, 'tệp'), c.id);
    if (!f) throw notFound('Không tìm thấy tệp');
    db.run('UPDATE files SET deleted_at = ?, deleted_by = ? WHERE id = ?', now(), req.user.id, f.id);
    logCase(req, 'case.file_delete', c, 'Xóa một tệp của');
    res.json({ ok: true });
  }));

  // ================================================================== NHẬP TỪ EXCEL
  const IMPORT_COLS = [
    { key: 'code', label: 'Mã hồ sơ', alias: ['ma ho so', 'ma hs'] },
    { key: 'kind', label: 'Loại đối tượng (hộ, tổ chức)', alias: ['loai doi tuong', 'loai ho so', 'doi tuong'] },
    { key: 'owners', label: 'Chủ sử dụng (nhiều người cách nhau dấu ;)', alias: ['chu su dung', 'ho ten', 'ten chu su dung', 'nguoi su dung', 'ten to chuc'] },
    { key: 'id_numbers', label: 'Số CCCD (cùng thứ tự, cách nhau dấu ;)', alias: ['so cccd', 'cccd', 'cmnd', 'can cuoc', 'so dinh danh'] },
    { key: 'phones', label: 'Điện thoại (cách nhau dấu ;)', alias: ['dien thoai', 'so dien thoai', 'sdt'] },
    { key: 'house_no', label: 'Số nhà', alias: ['so nha'] },
    { key: 'street', label: 'Tên đường', alias: ['ten duong', 'duong'] },
    { key: 'quarter', label: 'Khu phố', alias: ['khu pho'] },
    { key: 'ward', label: 'Phường', alias: ['phuong'] },
    { key: 'map_sheet', label: 'Số tờ', alias: ['so to', 'to ban do', 'to'] },
    { key: 'parcel_no', label: 'Số thửa', alias: ['so thua', 'thua dat', 'thua'] },
    { key: 'land_type', label: 'Loại đất', alias: ['loai dat'] },
    { key: 'parcel_area', label: 'Diện tích thửa (m²)', alias: ['dien tich thua', 'dt thua'] },
    { key: 'recover_area', label: 'Diện tích thu hồi (m²)', alias: ['dien tich thu hoi', 'dt thu hoi'] },
    { key: 'recover_kind', label: 'Thu hồi (toàn phần, một phần)', alias: ['thu hoi', 'hinh thuc thu hoi', 'toan phan mot phan'] },
    { key: 'legal_status', label: 'Pháp lý', alias: ['tinh trang phap ly', 'phap ly'] },
    { key: 'assets', label: 'Tài sản trên đất (cách nhau dấu ;)', alias: ['tai san tren dat', 'tai san'] },
    { key: 'team', label: 'Tổ phụ trách', alias: ['to phu trach', 'to boi thuong', 'to bt'] },
    { key: 'note', label: 'Ghi chú', alias: ['ghi chu'] },
  ];
  const norm = (s) => unaccent(String(s || '')).replace(/[^a-z0-9]+/g, ' ').trim();
  function mapHeader(cells) {
    const used = new Set(); const map = {};
    const pairs = [];
    for (const col of IMPORT_COLS) for (const a of [norm(col.label), ...col.alias]) pairs.push([col.key, a]);
    pairs.sort((a, b) => b[1].length - a[1].length);
    cells.forEach((h, idx) => {
      const n = norm(h);
      if (!n) return;
      for (const [key, a] of pairs) {
        if (used.has(key)) continue;
        if (n === a || (a.length >= 5 && (n.startsWith(`${a} `) || n.startsWith(a)))) { map[key] = idx; used.add(key); return; }
      }
    });
    return map;
  }
  const splitList = (v) => String(v ?? '').split(/[;\n]+/).map((s) => s.trim()).filter(Boolean);
  function parseNum(v) {
    if (v === null || v === undefined || v === '') return null;
    if (typeof v === 'number') return v;
    let s = String(v).replace(/\s|m2|m²/gi, '');
    if (s.includes(',') && s.includes('.')) s = s.replace(/\./g, '').replace(',', '.');
    else if (s.includes(',')) s = s.replace(',', '.');
    const n = Number(s);
    return Number.isFinite(n) ? n : NaN;
  }
  function matchCatalog(key, v) {
    if (!v) return null;
    const n = norm(v);
    const it = svc.cat.get(key).find((x) => norm(x.code) === n || norm(x.name) === n) || svc.cat.get(key).find((x) => norm(x.name).includes(n) || n.includes(norm(x.name)));
    return it ? it.code : null;
  }
  function matchTeam(v) {
    if (!v) return null;
    const n = norm(v);
    const ts = svc.teams();
    const t = ts.find((x) => norm(x.code) === n || norm(x.name) === n) || ts.find((x) => norm(x.name).includes(n));
    if (t) return t.id;
    const dg = n.match(/(\d+)/);
    if (dg) { const t2 = ts.find((x) => String(x.code || '').endsWith(dg[1])); if (t2) return t2.id; }
    return null;
  }
  function parseImport(projectId, b64) {
    if (!b64 || typeof b64 !== 'string') throw badRequest('Chưa chọn tệp Excel');
    let buf;
    try { buf = Buffer.from(b64.replace(/^data:[^,]*,/, ''), 'base64'); } catch { throw badRequest('Tệp không hợp lệ'); }
    if (buf.length < 100) throw badRequest('Tệp rỗng hoặc không hợp lệ');
    let sheets;
    try { sheets = readXlsx(buf); } catch (e) { throw badRequest('Không đọc được tệp Excel (.xlsx). Hãy lưu tệp dưới dạng Excel Workbook (.xlsx).'); }
    const sheet = sheets && sheets[0];
    if (!sheet || !sheet.rows.length) throw badRequest('Tệp không có dữ liệu');
    let headerIdx = -1; let map = {};
    for (let i = 0; i < Math.min(15, sheet.rows.length); i++) {
      const m = mapHeader(sheet.rows[i] || []);
      if (Object.keys(m).length > Object.keys(map).length) { map = m; headerIdx = i; }
    }
    if (headerIdx < 0 || map.map_sheet === undefined || map.parcel_no === undefined || map.owners === undefined) {
      throw badRequest('Không nhận ra dòng tiêu đề. Tệp cần có ít nhất các cột: Chủ sử dụng, Số tờ, Số thửa (tải tệp mẫu để xem).');
    }
    const headers = sheet.rows[headerIdx] || [];
    const existing = new Map();
    for (const x of db.all('SELECT code, map_sheet, parcel_no FROM gpmb_cases WHERE deleted_at IS NULL AND project_id = ?', projectId)) {
      if (x.map_sheet && x.parcel_no) existing.set(`${norm(x.map_sheet)}|${norm(x.parcel_no)}`, x.code);
    }
    const existingCodes = new Set(db.all('SELECT code FROM gpmb_cases WHERE deleted_at IS NULL AND project_id = ?', projectId).map((x) => String(x.code).toLowerCase()));
    const seen = new Map(); const seenCodes = new Set();
    const out = [];
    for (let i = headerIdx + 1; i < sheet.rows.length && out.length < 3000; i++) {
      const cells = sheet.rows[i] || [];
      const get = (k) => (map[k] !== undefined ? cells[map[k]] : null);
      if (!cells.some((v) => v !== null && v !== undefined && String(v).trim() !== '')) continue;
      const errors = []; const warnings = [];
      const names = splitList(get('owners'));
      const ids = splitList(get('id_numbers')); const phones = splitList(get('phones'));
      if (!names.length) errors.push('Thiếu chủ sử dụng');
      const owners = names.map((n, k) => ({ full_name: n.slice(0, 200), role: k === 0 ? 'owner' : 'co_owner', id_number: ids[k] ? String(ids[k]).replace(/\s/g, '') : null, phone: phones[k] ? String(phones[k]).trim() : null }));
      owners.forEach((o, k) => {
        if (o.id_number && !/^[0-9A-Za-z]{6,20}$/.test(o.id_number)) { errors.push(`Số CCCD người thứ ${k + 1} không hợp lệ`); }
        if (o.phone && !/^[0-9+ .()-]{6,20}$/.test(o.phone)) { warnings.push(`Điện thoại người thứ ${k + 1} không hợp lệ, bỏ qua`); o.phone = null; }
      });
      const sheetNo = String(get('map_sheet') ?? '').trim(); const parcelNo = String(get('parcel_no') ?? '').trim();
      if (!sheetNo || !parcelNo) errors.push('Thiếu số tờ hoặc số thửa');
      const pa = parseNum(get('parcel_area')); const ra = parseNum(get('recover_area'));
      if (Number.isNaN(pa)) errors.push('Diện tích thửa không phải số');
      if (Number.isNaN(ra)) errors.push('Diện tích thu hồi không phải số');
      if (pa && ra && ra > pa) errors.push('Diện tích thu hồi lớn hơn diện tích thửa');
      const rk = norm(get('recover_kind'));
      const recoverKind = rk ? (rk.includes('toan') ? 'full' : rk.includes('mot') ? 'partial' : null) : (pa && ra ? (Math.abs(pa - ra) < 0.001 ? 'full' : 'partial') : null);
      const kindN = norm(get('kind'));
      const kind = kindN.includes('to chuc') ? 'organization' : 'household';
      const landRaw = get('land_type'); const land = matchCatalog('land_types', landRaw);
      if (landRaw && !land) warnings.push(`Loại đất “${String(landRaw).slice(0, 40)}” chưa có trong danh mục, giữ nguyên`);
      const legalRaw = get('legal_status'); const legal = matchCatalog('legal_statuses', legalRaw);
      if (legalRaw && !legal) warnings.push('Tình trạng pháp lý chưa có trong danh mục, giữ nguyên');
      const assetsRaw = splitList(get('assets'));
      const assets = []; const assetsUnknown = [];
      for (const a of assetsRaw) { const code = matchCatalog('asset_types', a); if (code) assets.push(code); else assetsUnknown.push(a); }
      const teamRaw = get('team'); const team = matchTeam(teamRaw);
      if (teamRaw && !team) warnings.push(`Không nhận ra Tổ phụ trách “${String(teamRaw).slice(0, 30)}”`);
      const quarterRaw = get('quarter'); const quarter = matchCatalog('quarters', quarterRaw) || (quarterRaw ? String(quarterRaw).trim().slice(0, 50) : null);
      const wardRaw = get('ward'); const ward = matchCatalog('wards', wardRaw) || (wardRaw ? String(wardRaw).replace(/^ph(ư|u)ờ?ng\s*/i, '').trim().slice(0, 50) : null);
      let code = String(get('code') ?? '').trim().slice(0, 40) || null;
      if (code && (existingCodes.has(code.toLowerCase()) || seenCodes.has(code.toLowerCase()))) errors.push(`Mã hồ sơ ${code} đã tồn tại`);
      if (code) seenCodes.add(code.toLowerCase());
      let duplicate = null; let dupWith = null;
      if (sheetNo && parcelNo) {
        const k = `${norm(sheetNo)}|${norm(parcelNo)}`;
        if (existing.has(k)) { duplicate = 'db'; dupWith = existing.get(k); } else if (seen.has(k)) { duplicate = 'file'; dupWith = `dòng ${seen.get(k)}`; }
        if (!seen.has(k)) seen.set(k, i + 1);
      }
      const v = (x) => (x === null || x === undefined ? null : String(x).trim() || null);
      out.push({
        row: i + 1, errors, warnings, duplicate, dup_with: dupWith,
        data: {
          code, kind, owners, house_no: v(get('house_no')), street: v(get('street')), quarter, ward,
          map_sheet: sheetNo || null, parcel_no: parcelNo || null, land_type: land || (landRaw ? String(landRaw).trim().slice(0, 50) : null),
          parcel_area: Number.isNaN(pa) ? null : pa, recover_area: Number.isNaN(ra) ? null : ra, recover_kind: recoverKind,
          legal_status: legal || (legalRaw ? String(legalRaw).trim().slice(0, 50) : null), assets, assets_note: assetsUnknown.join('; ') || null,
          team_dept_id: team, note: v(get('note')),
        },
      });
    }
    return {
      header_row: headerIdx + 1, sheet: sheet.name,
      mapped: IMPORT_COLS.filter((c) => map[c.key] !== undefined).map((c) => ({ key: c.key, label: c.label, column: String(headers[map[c.key]] ?? '') })),
      missing: IMPORT_COLS.filter((c) => map[c.key] === undefined).map((c) => c.label),
      rows: out,
    };
  }
  r.get('/import/template', (req, res) => {
    viewGuard(req);
    const cols = IMPORT_COLS.map((c) => ({ label: c.label, key: c.key, type: ['parcel_area', 'recover_area'].includes(c.key) ? 'number' : 'text', width: c.key === 'owners' ? 34 : c.key === 'note' ? 30 : 18 }));
    const sample = [{ code: '', kind: 'Hộ gia đình', owners: 'Nguyễn Văn A; Trần Thị B', id_numbers: '', phones: '', house_no: '12/3', street: 'Bình Quới', quarter: 'Khu phố 17', ward: 'Bình Quới', map_sheet: '5', parcel_no: '123', land_type: 'Đất ở', parcel_area: 120.5, recover_area: 45.2, recover_kind: 'Một phần', legal_status: 'Có giấy chứng nhận quyền sử dụng đất', assets: 'Nhà ở; Cây trồng', team: 'Tổ 1', note: 'Dòng mẫu — xóa trước khi nhập' }];
    const buf = buildXlsx([{ name: 'Danh sách hồ sơ', columns: cols, rows: sample }]);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent('mau-nhap-ho-so-gpmb.xlsx')}`);
    res.send(buf);
  });
  const importGuard = (req) => {
    need(svc.canManageAny(req.user), 'Chỉ cán bộ bồi thường (quyền gpmb.manage) được nhập hồ sơ');
    const pid = toInt((req.body || {}).project_id);
    if (!pid || (ipm() && !ipm().exists(pid))) throw badRequest('Chọn dự án hợp lệ');
    return pid;
  };
  r.post('/import/preview', ah(async (req, res) => {
    const pid = importGuard(req);
    const out = parseImport(pid, req.body.file_b64);
    const counts = { total: out.rows.length, error: out.rows.filter((x) => x.errors.length).length, duplicate: out.rows.filter((x) => !x.errors.length && x.duplicate).length };
    counts.ok = counts.total - counts.error - counts.duplicate;
    res.json({ ...out, counts });
  }));
  r.post('/import/commit', ah(async (req, res) => {
    const pid = importGuard(req);
    const includeDup = !!req.body.include_duplicates;
    const out = parseImport(pid, req.body.file_b64);
    const mine = svc.userTeams(req.user);
    let created = 0; let skipped = 0;
    const t = now();
    const newIds = [];
    db.tx(() => {
      for (const x of out.rows) {
        if (x.errors.length || (x.duplicate && !includeDup)) { skipped++; continue; }
        const d = x.data;
        const code = d.code || nextCode(pid);
        const teamId = d.team_dept_id || (mine.length === 1 ? mine[0] : null);
        const id = db.insert('gpmb_cases', {
          project_id: pid, code, kind: d.kind, house_no: d.house_no, street: d.street, quarter: d.quarter, ward: d.ward,
          map_sheet: d.map_sheet, parcel_no: d.parcel_no, land_type: d.land_type, parcel_area: d.parcel_area, recover_area: d.recover_area,
          recover_kind: d.recover_kind, legal_status: d.legal_status, assets: JSON.stringify(d.assets || []), assets_note: d.assets_note,
          team_dept_id: teamId, note: d.note, status: 'open', enforce: 0, created_by: req.user.id, created_at: t, updated_at: t,
        });
        saveOwners(id, d.owners);
        newIds.push({ id, code });
        created++;
      }
    });
    audit.log(req, 'gpmb.import', 'gpmb', null, `Nhập ${created} hồ sơ từ Excel (bỏ qua ${skipped} dòng)`, { project_id: pid });
    for (const c of newIds) emitUpdated(c, 'created', req.user);
    res.json({ created, skipped });
  }));

  // ================================================================== BÁO CÁO TIẾN ĐỘ GPMB
  r.get('/report', (req, res) => {
    viewGuard(req);
    const money = svc.reportMoney(req.user);
    const pid = toInt(req.query.project_id);
    const projectIds = pid ? [pid] : db.all('SELECT DISTINCT project_id FROM gpmb_cases WHERE deleted_at IS NULL ORDER BY project_id').map((x) => x.project_id);
    const rows = projectIds.map((id) => {
      const p = projectInfo(id);
      const s = svc.stats('c.project_id = ?', [id]);
      return { project_id: id, project: p ? `${p.code}: ${p.name}` : `Dự án #${id}`, ...s };
    });
    const teamRows = [];
    if (pid) {
      const teamIds = db.all('SELECT DISTINCT team_dept_id FROM gpmb_cases WHERE deleted_at IS NULL AND project_id = ?', pid).map((x) => x.team_dept_id);
      for (const tid of teamIds) teamRows.push({ team_id: tid, team: tid ? teamName(tid) : 'Chưa phân Tổ', ...svc.stats(tid ? 'c.project_id = ? AND c.team_dept_id = ?' : 'c.project_id = ? AND c.team_dept_id IS NULL', tid ? [pid, tid] : [pid]) });
    }
    const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : 0);
    const issueNames = Object.fromEntries(svc.cat.get('issue_types').map((x) => [x.code, x.name]));
    const decorate = (x) => {
      const o = { ...x, area_pct: pct(x.area_handed, x.area_total), handed_pct: pct(x.handed, x.total), issues_text: Object.entries(x.by_issue).map(([k, n]) => `${issueNames[k] || k}: ${n}`).join('; ') };
      if (!money) { delete o.plan_total; delete o.paid_amount; }
      return o;
    };
    const data = rows.map(decorate);
    const cols = [
      { label: 'Dự án', key: 'project', width: 44 }, { label: 'Tổng hồ sơ', key: 'total', type: 'number' }, { label: 'Đã kiểm đếm', key: 'counted', type: 'number' },
      { label: 'Đã niêm yết dự thảo', key: 'listed', type: 'number' }, { label: 'Đã phê duyệt phương án', key: 'approved', type: 'number' },
      { label: 'Đã chi trả (hồ sơ)', key: 'paid', type: 'number' },
      ...(money ? [{ label: 'Giá trị phương án được duyệt (đồng)', key: 'plan_total', type: 'number', width: 20 }, { label: 'Số tiền đã chi trả (đồng)', key: 'paid_amount', type: 'number', width: 20 }] : []),
      { label: 'Đã có QĐ thu hồi đất', key: 'recovered_decision', type: 'number' }, { label: 'Đã bàn giao mặt bằng (hồ sơ)', key: 'handed', type: 'number' },
      { label: 'Diện tích đã bàn giao (m²)', key: 'area_handed', type: 'number' }, { label: 'Tổng diện tích thu hồi (m²)', key: 'area_total', type: 'number' },
      { label: 'Tỷ lệ diện tích đã bàn giao (%)', key: 'area_pct', type: 'number' }, { label: 'Hồ sơ vướng mắc', key: 'blocked', type: 'number' },
      { label: 'Phân loại vướng mắc', key: 'issues_text', width: 40 }, { label: 'Quá hạn chi trả', key: 'overdue_payment', type: 'number' },
    ];
    if (req.query.format === 'xlsx') {
      audit.log(req, 'gpmb.report.export', 'gpmb', null, `Xuất báo cáo tiến độ GPMB (${data.length} dự án)`);
      if (pid && teamRows.length) {
        const buf = buildXlsx([
          { name: 'Theo dự án', columns: cols, rows: data },
          { name: 'Theo Tổ phụ trách', columns: [{ label: 'Tổ phụ trách', key: 'team', width: 30 }, ...cols.slice(1)], rows: teamRows.map(decorate) },
        ]);
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent('bao-cao-tien-do-gpmb.xlsx')}`);
        return res.send(buf);
      }
      return sendCsv(res, 'bao-cao-tien-do-gpmb.xlsx', cols, data);
    }
    const total = data.reduce((t, x) => { for (const k of ['total', 'counted', 'listed', 'approved', 'paid', 'handed', 'blocked', 'area_total', 'area_handed', 'recovered_decision', 'overdue_payment', ...(money ? ['plan_total', 'paid_amount'] : [])]) t[k] = (t[k] || 0) + (x[k] || 0); return t; }, {});
    total.area_total = Math.round((total.area_total || 0) * 10) / 10; total.area_handed = Math.round((total.area_handed || 0) * 10) / 10;
    total.area_pct = pct(total.area_handed, total.area_total);
    res.json({ rows: data, teams: teamRows.map(decorate), total, money, columns: cols.map((c) => ({ key: c.key, label: c.label, type: c.type })), generated_at: now() });
  });

  // ================================================================== CẤU HÌNH
  r.get('/settings', (req, res) => {
    viewGuard(req);
    res.json({
      catalogs: svc.cat.describe(), options: svc.cat.options(), options_basis: C.OPTIONS_BASIS, milestones: C.MILESTONES,
      teams: svc.teams(), departments: db.all('SELECT id, code, name, parent_id FROM departments WHERE deleted_at IS NULL ORDER BY sort_order, id'),
      can_edit: svc.canSettings(req.user),
    });
  });
  r.put('/settings/catalogs/:key', ah(async (req, res) => {
    need(svc.canSettings(req.user), 'Bạn không có quyền sửa danh mục');
    const key = String(req.params.key);
    const def = C.CATALOGS[key];
    if (!def) throw notFound('Không có danh mục này');
    const items = Array.isArray((req.body || {}).items) ? req.body.items : null;
    if (!items || !items.length) throw badRequest('Danh mục phải có ít nhất một mục');
    if (items.length > 200) throw badRequest('Danh mục tối đa 200 mục');
    const seen = new Set();
    const clean = items.map((it, i) => {
      let code = String((it && it.code) || '').trim().slice(0, 30);
      const name = String((it && it.name) || '').trim().slice(0, 300);
      if (!name) throw badRequest(`Dòng ${i + 1}: cần nhập tên`);
      if (!code) {
        if (!def.stepList) throw badRequest(`Dòng ${i + 1}: cần nhập mã`);
        do { code = `s${Math.random().toString(36).slice(2, 8)}`; } while (seen.has(code));
      }
      if (seen.has(code.toLowerCase())) throw badRequest(`Mã “${code}” bị trùng`);
      seen.add(code.toLowerCase());
      const o = { code, name };
      const note = String((it && it.note) || '').trim().slice(0, 500);
      if (note) o.note = note;
      if (def.stepList) {
        o.no = String((it && it.no) || '').trim().slice(0, 10);
        const ms = String((it && it.milestone) || '');
        if (ms && !C.MILESTONES[ms]) throw badRequest(`Dòng ${i + 1}: mốc báo cáo không hợp lệ`);
        if (ms) o.milestone = ms;
      }
      return o;
    });
    if (def.stepList) {
      const ms = clean.map((x) => x.milestone).filter(Boolean);
      if (new Set(ms).size !== ms.length) throw badRequest('Mỗi mốc báo cáo chỉ gắn với một bước');
    }
    settings.set(`gpmb.catalog.${key}`, clean, req.user.id);
    audit.log(req, 'gpmb.settings.catalog', 'gpmb', null, `Cập nhật danh mục “${def.label}” (${clean.length} mục)`);
    res.json({ ok: true, items: clean });
  }));
  r.delete('/settings/catalogs/:key', ah(async (req, res) => {
    need(svc.canSettings(req.user), 'Bạn không có quyền sửa danh mục');
    const def = C.CATALOGS[String(req.params.key)];
    if (!def) throw notFound('Không có danh mục này');
    settings.set(`gpmb.catalog.${req.params.key}`, null, req.user.id);
    audit.log(req, 'gpmb.settings.catalog_reset', 'gpmb', null, `Khôi phục mặc định danh mục “${def.label}”`);
    res.json({ ok: true });
  }));
  r.put('/settings/options', ah(async (req, res) => {
    need(svc.canSettings(req.user), 'Bạn không có quyền sửa tham số');
    const b = req.body || {};
    const out = { ...svc.cat.options() };
    if (b.restrict_team !== undefined) out.restrict_team = !!b.restrict_team;
    if (b.team_dept_ids !== undefined) {
      if (b.team_dept_ids === null || (Array.isArray(b.team_dept_ids) && !b.team_dept_ids.length)) out.team_dept_ids = null;
      else {
        const ids = (Array.isArray(b.team_dept_ids) ? b.team_dept_ids : []).map(Number).filter((n) => Number.isInteger(n) && n > 0);
        for (const id of ids) if (!db.get('SELECT 1 FROM departments WHERE id = ? AND deleted_at IS NULL', id)) throw badRequest('Tổ phụ trách không tồn tại');
        out.team_dept_ids = [...new Set(ids)];
      }
    }
    for (const [k, max] of [['payment_days', 365], ['listing_days', 365], ['notice_days_agri', 730], ['notice_days_nonagri', 730]]) {
      if (b[k] === undefined) continue;
      const n = Number(b[k]);
      if (!Number.isInteger(n) || n < 0 || n > max) throw badRequest(`Giá trị “${k}” phải là số nguyên 0–${max}`);
      out[k] = n;
    }
    settings.set('gpmb.options', out, req.user.id);
    audit.log(req, 'gpmb.settings.options', 'gpmb', null, 'Cập nhật tham số module Bồi thường – GPMB', out);
    res.json({ ok: true, options: out });
  }));
}

module.exports = { buildRoutes };
