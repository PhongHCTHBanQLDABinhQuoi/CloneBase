'use strict';
/**
 * ĐỀ XUẤT CẬP NHẬT THÔNG TIN NHÂN SỰ: nhân viên gửi thay đổi (trường hồ sơ theo chính sách “phải duyệt”, người phụ thuộc,
 * giấy tờ); cán bộ tổ chức – nhân sự duyệt hoặc từ chối (từng đề xuất hoặc hàng loạt); lưu lịch sử; cấu hình trường nào
 * sửa thẳng, trường nào phải duyệt (Danh mục, Quy định tự cập nhật).
 * Duyệt cần ĐÚNG quyền hrm.manage (đề xuất có thể chứa CCCD, BHXH, MST, tài khoản ngân hàng).
 * Sau khi quyết định phát sự kiện 'hrm.change_request.decided' (không kèm giá trị trường) — module Hội nhập dùng để hoàn thành đầu mục.
 */
const { ah, validate, badRequest, forbidden, notFound, toInt, sendCsv, now } = require('../../core/http');
const { inList } = require('./service');

const KINDS = { profile: 'Thông tin hồ sơ', dependent: 'Người phụ thuộc, gia đình', document: 'Giấy tờ' };
const ACTIONS = { update: 'Cập nhật', create: 'Thêm mới', delete: 'Xóa' };
const STATUS = { pending: 'Chờ duyệt', approved: 'Đã duyệt', rejected: 'Từ chối', cancelled: 'Đã hủy' };

/** Câu tóm tắt KHÔNG chứa dữ liệu gia đình/giấy tờ (tên thân nhân, loại giấy tờ) — cho người xem không đủ quyền. */
const neutralSummary = (kind, action) => `${ACTIONS[action] || ACTIONS.update} ${kind === 'dependent' ? 'người phụ thuộc' : 'giấy tờ'}`;
/** Tóm tắt ghi nhật ký hệ thống: đề xuất người phụ thuộc không ghi tên thân nhân. */
const auditSummary = (cr) => (cr.kind === 'dependent' ? neutralSummary(cr.kind, cr.action) : (cr.summary || ''));

function extend(ctx, svc) {
  const { db, notify, audit } = ctx;
  const T = () => now();

  /** Nhãn các trường trong đề xuất hồ sơ (không chứa giá trị). */
  function profileLabels(payload) {
    const out = [];
    for (const k of Object.keys(payload || {})) {
      if (k === 'custom') for (const fid of Object.keys(payload.custom || {})) out.push(svc.customLabel(Number(String(fid).replace(/^cf_/, ''))));
      else out.push(svc.fieldLabel(k));
    }
    return out;
  }
  function beforeOfProfile(uid, payload) {
    const p = svc.profileRow(uid); const u = svc.userRow(uid) || {};
    const out = {};
    for (const k of Object.keys(payload || {})) {
      if (k === 'custom') {
        out.custom = {};
        for (const fid of Object.keys(payload.custom || {})) {
          const v = db.get('SELECT value FROM hrm_custom_values WHERE user_id = ? AND field_id = ?', uid, Number(String(fid).replace(/^cf_/, '')));
          out.custom[fid] = v ? v.value : null;
        }
      } else out[k] = svc.FIELD_MAP[k] ? (p[k] ?? null) : (u[k] ?? null);
    }
    return out;
  }
  const reviewerIds = () => {
    const rv = ctx.settings.get('hrm.change_reviewer_id', null);
    return rv ? [Number(rv)] : svc.hrIds();
  };

  /**
   * Tạo đề xuất. reqOrActor: request Express (để ghi nhật ký) hoặc { user }.
   * spec: { kind, action, target_id, payload, note, summary, source, source_id, file_ids }
   */
  function createChangeRequest(reqOrActor, uid, spec) {
    const actor = reqOrActor.user;
    const kind = spec.kind; const action = spec.action || 'update';
    if (!KINDS[kind] || !ACTIONS[action]) throw badRequest('Loại đề xuất không hợp lệ');
    const subject = svc.userRow(uid);
    if (!subject) throw notFound('Không tìm thấy nhân sự');
    let labels = []; let before = null; let summary = spec.summary || '';
    if (kind === 'profile') {
      labels = profileLabels(spec.payload);
      if (!labels.length) throw badRequest('Đề xuất không có thay đổi nào');
      before = beforeOfProfile(uid, spec.payload);
      summary = summary || `Cập nhật: ${labels.join(', ')}`;
    } else if (kind === 'dependent') {
      before = spec.target_id ? db.get('SELECT * FROM hrm_dependents WHERE id = ?', spec.target_id) : null;
      summary = summary || `${ACTIONS[action]} người phụ thuộc: ${(spec.payload && spec.payload.full_name) || (before && before.full_name) || ''}`.trim();
      labels = [summary];
    } else if (kind === 'document') {
      before = spec.target_id ? db.get('SELECT * FROM hrm_documents WHERE id = ?', spec.target_id) : null;
      const typeId = (spec.payload && spec.payload.type_id) || (before && before.type_id);
      const tname = typeId ? (db.get('SELECT name FROM hrm_doc_types WHERE id = ?', typeId) || {}).name : '';
      summary = summary || `${ACTIONS[action]} giấy tờ: ${tname || ''}`.trim();
      labels = [summary];
    }
    const assigned = ctx.settings.get('hrm.change_reviewer_id', null);
    const id = db.tx(() => {
      const nid = db.insert('hrm_change_requests', {
        user_id: uid, kind, action, target_id: spec.target_id || null, payload: JSON.stringify(spec.payload || {}), before_data: before ? JSON.stringify(before) : null,
        summary: String(summary).slice(0, 500), note: spec.note ? String(spec.note).slice(0, 2000) : null, status: 'pending', assigned_to: assigned || null,
        source: spec.source || null, source_id: spec.source_id || null, created_by: actor.id, created_at: T(), updated_at: T(),
      });
      if (Array.isArray(spec.file_ids) && spec.file_ids.length) svc.attachOwn(actor, spec.file_ids, 'hrm_change_request', nid);
      return nid;
    });
    audit.log(reqOrActor, 'hrm.change.create', 'hrm_change_request', id, `Gửi đề xuất cập nhật thông tin (${subject.full_name}): ${auditSummary({ kind, action, summary })}`);
    notify.send(reviewerIds(), {
      type: 'hrm.change_request', title: `Đề xuất cập nhật thông tin nhân sự: ${subject.full_name}`, body: summary.slice(0, 300),
      link: `/hrm/changes/${id}`, entity: 'hrm_change_request', entityId: id, actorId: actor.id,
    });
    return { id, labels };
  }

  /** Áp dụng đề xuất đã duyệt. Trả về id kết quả (người phụ thuộc / giấy tờ) nếu có. */
  function applyChangeRequest(actor, cr) {
    const payload = svc.parseJson(cr.payload, {});
    if (cr.kind === 'profile') { svc.applyProfile(actor, cr.user_id, payload, { reveal: true }); return null; }
    if (cr.kind === 'dependent') return svc.applyDependent(actor, cr.user_id, cr.action, cr.target_id, payload);
    if (cr.kind === 'document') return svc.applyDocument(actor, cr.user_id, cr.action, cr.target_id, payload, { requestId: cr.id });
    throw badRequest('Loại đề xuất không hợp lệ');
  }

  function decide(req, cr, approve, note) {
    if (cr.status !== 'pending') throw badRequest('Đề xuất không còn ở trạng thái chờ duyệt');
    let resultId = null;
    db.tx(() => {
      if (approve) resultId = applyChangeRequest(req.user, cr);
      db.update('hrm_change_requests', cr.id, {
        status: approve ? 'approved' : 'rejected', reviewer_id: req.user.id, reviewed_at: T(), review_note: note || null, result_id: resultId || null, updated_at: T(),
      });
    });
    const subject = svc.userRow(cr.user_id) || {};
    audit.log(req, approve ? 'hrm.change.approve' : 'hrm.change.reject', 'hrm_change_request', cr.id, `${approve ? 'Duyệt' : 'Từ chối'} đề xuất cập nhật thông tin (${subject.full_name || ''}): ${auditSummary(cr)}`);
    notify.send([cr.user_id, cr.created_by], {
      type: 'hrm.change_decided', title: approve ? 'Đề xuất cập nhật thông tin của bạn đã được duyệt' : 'Đề xuất cập nhật thông tin của bạn bị từ chối',
      body: `${cr.summary || ''}${note ? `. Ý kiến: ${note}` : ''}`.slice(0, 500), link: `/hrm/changes/${cr.id}`, entity: 'hrm_change_request', entityId: cr.id, actorId: req.user.id,
    });
    ctx.events.emit('hrm.change_request.decided', {
      id: cr.id, type: 'hrm.change_request', title: cr.summary, status: approve ? 'approved' : 'rejected', user_id: cr.user_id, actor_id: req.user.id,
      source: cr.source || null, source_id: cr.source_id || null, note: note || null,
    });
    return resultId;
  }

  const getRequest = (id) => (id ? db.get('SELECT * FROM hrm_change_requests WHERE id = ? AND deleted_at IS NULL', id) : null);
  const canViewRequest = (user, cr) => !!cr && !!user && (cr.user_id === user.id || cr.created_by === user.id || svc.hasSensitive(user));

  Object.assign(svc, { createChangeRequest, applyChangeRequest, decideChangeRequest: decide, getChangeRequest: getRequest, canViewChangeRequest: canViewRequest, CHANGE_KINDS: KINDS, CHANGE_STATUS: STATUS });
}

function routes(r, ctx, H) {
  const { db, audit } = ctx;
  const { svc, needSensitive } = H;

  /** Che giá trị nhạy cảm trong đề xuất khi người xem không có quyền (VD quản trị '*'). */
  function present(user, cr) {
    const subject = svc.userRow(cr.user_id) || db.get('SELECT id, full_name FROM users WHERE id = ?', cr.user_id) || {};
    const out = {
      ...cr, payload: svc.parseJson(cr.payload, {}), before_data: svc.parseJson(cr.before_data, null),
      user_name: subject.full_name, department_name: subject.department_name || null,
      created_by_name: (db.get('SELECT full_name FROM users WHERE id = ?', cr.created_by) || {}).full_name,
      reviewer_name: cr.reviewer_id ? (db.get('SELECT full_name FROM users WHERE id = ?', cr.reviewer_id) || {}).full_name : null,
      kind_label: svc.CHANGE_KINDS[cr.kind], action_label: ACTIONS[cr.action], status_label: STATUS[cr.status],
    };
    const full = svc.canViewSensitive(user, cr.user_id);
    // Thông tin gia đình, giấy tờ: chỉ chính chủ, người gửi đề xuất và người có ĐÚNG quyền hrm.manage thấy giá trị;
    // người khác (VD quản trị '*') chỉ thấy nhãn trường, mọi giá trị bị che, tóm tắt không còn tên thân nhân.
    const open = full || cr.created_by === user.id;
    // Danh sách thay đổi dạng dòng (nhãn, giá trị cũ, giá trị mới)
    const lines = [];
    if (cr.kind === 'profile') {
      for (const [k, v] of Object.entries(out.payload)) {
        if (k === 'custom') {
          for (const [fid, cv] of Object.entries(v || {})) {
            const f = svc.customField(Number(String(fid).replace(/^cf_/, '')));
            const mask = f && f.sensitive && !full;
            lines.push({ key: `cf_${fid}`, label: f ? f.label : `Trường #${fid}`, before: mask ? '***' : ((out.before_data || {}).custom || {})[fid] ?? null, after: mask ? '***' : cv, sensitive: !!(f && f.sensitive) });
          }
          continue;
        }
        const sens = svc.SENSITIVE.includes(k);
        lines.push({ key: k, label: svc.fieldLabel(k), before: sens && !full ? '***' : (out.before_data || {})[k] ?? null, after: sens && !full ? '***' : v, sensitive: sens });
      }
    } else {
      const LBL = cr.kind === 'dependent'
        ? { full_name: 'Họ và tên', relation: 'Quan hệ', dob: 'Ngày sinh', id_number: 'Số định danh/CCCD', tax_code: 'Mã số thuế', is_tax_dependent: 'Đăng ký giảm trừ gia cảnh', from_date: 'Giảm trừ từ ngày', to_date: 'Đến ngày', note: 'Ghi chú' }
        : { type_id: 'Loại giấy tờ', doc_no: 'Số hiệu', issue_date: 'Ngày cấp', issue_place: 'Nơi cấp', expiry_date: 'Ngày hết hạn', note: 'Ghi chú' };
      const SENS = cr.kind === 'dependent' ? ['id_number', 'tax_code'] : ['doc_no'];
      const keys = cr.action === 'delete' ? Object.keys(LBL).filter((k) => out.before_data && out.before_data[k] !== undefined) : Object.keys(LBL).filter((k) => out.payload[k] !== undefined);
      for (const k of keys) {
        const mask = !open || (SENS.includes(k) && !full);
        let b = out.before_data ? out.before_data[k] ?? null : null; let a = cr.action === 'delete' ? null : out.payload[k] ?? null;
        if (k === 'type_id') { const nm = (id) => (id ? (db.get('SELECT name FROM hrm_doc_types WHERE id = ?', id) || {}).name : null); b = nm(b); a = nm(a); }
        lines.push({ key: k, label: LBL[k], before: mask ? '***' : b, after: mask ? '***' : a, sensitive: SENS.includes(k) });
      }
    }
    out.lines = lines;
    if (!open && cr.kind !== 'profile') out.summary = neutralSummary(cr.kind, cr.action);
    if (!full) { out.payload = null; out.before_data = null; }
    out.files = svc.canViewChangeRequest(user, cr) ? ctx.files.listFor('hrm_change_request', cr.id) : [];
    out.can = {
      decide: cr.status === 'pending' && svc.hasSensitive(user),
      cancel: cr.status === 'pending' && (cr.created_by === user.id || cr.user_id === user.id),
    };
    return out;
  }

  function listQuery(user, q) {
    const where = ['c.deleted_at IS NULL']; const params = [];
    const hr = svc.hasSensitive(user) || svc.canManage(user);
    if (!hr || q.mine === '1') { where.push('(c.user_id = ? OR c.created_by = ?)'); params.push(user.id, user.id); }
    if (STATUS[q.status]) { where.push('c.status = ?'); params.push(q.status); }
    if (KINDS[q.kind]) { where.push('c.kind = ?'); params.push(q.kind); }
    if (toInt(q.user_id)) { where.push('c.user_id = ?'); params.push(toInt(q.user_id)); }
    if (q.q) {
      // Người không có đúng quyền hrm.manage không được dò tên thân nhân qua ô tìm kiếm (tóm tắt của người khác đã bị rút gọn).
      if (svc.hasSensitive(user)) { where.push('(u.full_name LIKE ? OR c.summary LIKE ?)'); params.push(`%${q.q}%`, `%${q.q}%`); }
      else { where.push("(u.full_name LIKE ? OR (c.summary LIKE ? AND (c.kind = 'profile' OR c.user_id = ? OR c.created_by = ?)))"); params.push(`%${q.q}%`, `%${q.q}%`, user.id, user.id); }
    }
    return { where: where.join(' AND '), params };
  }

  r.get('/changes', (req, res) => {
    const { where, params } = listQuery(req.user, req.query);
    const { page, size } = H.listParams(req.query);
    const total = db.value(`SELECT COUNT(*) FROM hrm_change_requests c LEFT JOIN users u ON u.id = c.user_id WHERE ${where}`, ...params);
    const rows = db.all(`SELECT c.id, c.user_id, c.kind, c.action, c.summary, c.status, c.note, c.source, c.created_by, c.created_at, c.reviewer_id, c.reviewed_at, c.review_note,
                           u.full_name AS user_name, d.name AS department_name, rv.full_name AS reviewer_name
                         FROM hrm_change_requests c LEFT JOIN users u ON u.id = c.user_id LEFT JOIN departments d ON d.id = u.department_id
                         LEFT JOIN users rv ON rv.id = c.reviewer_id WHERE ${where}
                         ORDER BY CASE c.status WHEN 'pending' THEN 0 ELSE 1 END, c.id DESC LIMIT ? OFFSET ?`, ...params, size, (page - 1) * size)
      .map((c) => ({ ...c, kind_label: KINDS[c.kind], action_label: ACTIONS[c.action], status_label: STATUS[c.status] }));
    // Tóm tắt đề xuất người phụ thuộc/giấy tờ của NGƯỜI KHÁC chứa tên thân nhân: rút gọn với người không có đúng quyền hrm.manage.
    if (!svc.hasSensitive(req.user)) {
      for (const c of rows) if (c.kind !== 'profile' && c.user_id !== req.user.id && c.created_by !== req.user.id) c.summary = neutralSummary(c.kind, c.action);
    }
    if (req.query.format === 'csv' || req.query.format === 'xlsx') {
      return sendCsv(res, 'de-xuat-cap-nhat-thong-tin.csv', [
        { label: 'Số', key: 'id' }, { label: 'Nhân sự', key: 'user_name' }, { label: 'Phòng', key: 'department_name' }, { label: 'Loại', key: 'kind_label' },
        { label: 'Nội dung', key: 'summary' }, { label: 'Ngày gửi', key: 'created_at', type: 'date' }, { label: 'Trạng thái', key: 'status_label' },
        { label: 'Người duyệt', key: 'reviewer_name' }, { label: 'Ngày duyệt', key: 'reviewed_at', type: 'date' }, { label: 'Ý kiến', key: 'review_note' },
      ], rows);
    }
    res.json({ rows, total, page, size, can_review: svc.hasSensitive(req.user) });
  });

  r.get('/changes/:rid', (req, res) => {
    const cr = svc.getChangeRequest(toInt(req.params.rid));
    if (!cr) throw notFound('Không tìm thấy đề xuất');
    if (!svc.canViewChangeRequest(req.user, cr) && !svc.canManage(req.user)) throw forbidden('Bạn không có quyền xem đề xuất này');
    res.json(present(req.user, cr));
  });

  r.post('/changes/:rid/approve', ah(async (req, res) => {
    needSensitive(req);
    const cr = svc.getChangeRequest(toInt(req.params.rid));
    if (!cr) throw notFound('Không tìm thấy đề xuất');
    const { note } = validate(req.body, { note: { type: 'string', max: 2000, label: 'Ý kiến' } });
    const resultId = svc.decideChangeRequest(req, cr, true, note);
    res.json({ ok: true, result_id: resultId });
  }));
  r.post('/changes/:rid/reject', ah(async (req, res) => {
    needSensitive(req);
    const cr = svc.getChangeRequest(toInt(req.params.rid));
    if (!cr) throw notFound('Không tìm thấy đề xuất');
    const { note } = validate(req.body, { note: { type: 'string', required: true, max: 2000, label: 'Lý do từ chối' } });
    svc.decideChangeRequest(req, cr, false, note);
    res.json({ ok: true });
  }));
  /** Duyệt / từ chối hàng loạt: từng đề xuất xử lý riêng, đề xuất lỗi (VD trùng CCCD) không làm hỏng các đề xuất khác. */
  r.post('/changes/bulk', ah(async (req, res) => {
    needSensitive(req);
    const data = validate(req.body, {
      ids: { type: 'array', of: 'int', required: true, label: 'Danh sách đề xuất' },
      action: { type: 'enum', values: ['approve', 'reject'], required: true, label: 'Thao tác' },
      note: { type: 'string', max: 2000, label: 'Ý kiến' },
    });
    if (!data.ids.length) throw badRequest('Chưa chọn đề xuất nào');
    if (data.ids.length > 200) throw badRequest('Tối đa 200 đề xuất mỗi lần');
    if (data.action === 'reject' && !data.note) throw badRequest('Cần nhập lý do từ chối');
    const results = [];
    for (const id of data.ids) {
      const cr = svc.getChangeRequest(id);
      if (!cr) { results.push({ id, ok: false, error: 'Không tìm thấy' }); continue; }
      try { svc.decideChangeRequest(req, cr, data.action === 'approve', data.note); results.push({ id, ok: true }); } catch (e) { results.push({ id, ok: false, error: e.message }); }
    }
    res.json({ ok: true, done: results.filter((x) => x.ok).length, failed: results.filter((x) => !x.ok).length, results });
  }));
  r.post('/changes/:rid/cancel', ah(async (req, res) => {
    const cr = svc.getChangeRequest(toInt(req.params.rid));
    if (!cr) throw notFound('Không tìm thấy đề xuất');
    if (cr.created_by !== req.user.id && cr.user_id !== req.user.id) throw forbidden('Chỉ người gửi được hủy đề xuất');
    if (cr.status !== 'pending') throw badRequest('Đề xuất không còn ở trạng thái chờ duyệt');
    db.update('hrm_change_requests', cr.id, { status: 'cancelled', updated_at: now() });
    audit.log(req, 'hrm.change.cancel', 'hrm_change_request', cr.id, `Hủy đề xuất cập nhật thông tin: ${auditSummary(cr)}`);
    ctx.events.emit('hrm.change_request.decided', { id: cr.id, type: 'hrm.change_request', status: 'cancelled', user_id: cr.user_id, actor_id: req.user.id, source: cr.source || null, source_id: cr.source_id || null });
    res.json({ ok: true });
  }));

  // ------------------------------------------------------------------ Quy định tự cập nhật (trường nào sửa thẳng, trường nào phải duyệt)
  r.get('/edit-policy', (req, res) => {
    const pol = svc.policy();
    const groups = { personal: 'Cá nhân, liên hệ', sensitive: 'Giấy tờ tùy thân, BHXH, thuế, ngân hàng (nhạy cảm)', qualification: 'Trình độ', employment: 'Công việc, tiền lương' };
    const items = [
      ...Object.entries(svc.USER_FIELDS).map(([k, f]) => ({ key: k, label: f.label, group: 'Thông tin chung', value: pol[k], allow_direct: k !== 'joined_at' })),
      ...svc.FIELDS.map((f) => ({ key: f.key, label: f.label, group: groups[f.group], value: pol[f.key], allow_direct: f.group !== 'employment' })),
      ...svc.customFields({ all: true }).map((f) => ({ key: `cf_${f.id}`, label: f.label, group: `Trường tùy chỉnh${f.group_name ? `: ${f.group_name}` : ''}`, value: pol[`cf_${f.id}`], allow_direct: true })),
    ];
    res.json({ items, options: svc.POLICY, note: 'Người phụ thuộc và giấy tờ do nhân viên tự khai luôn phải được duyệt.' });
  });
  r.put('/edit-policy', ah(async (req, res) => {
    H.needManage(req);
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const pol = svc.policy();
    const saved = { ...(ctx.settings.get('hrm.self_edit_policy', {}) || {}) };
    for (const [k, v] of Object.entries(body)) {
      if (!(k in pol)) continue;
      if (!svc.POLICY[v]) throw badRequest(`Giá trị không hợp lệ cho ${svc.fieldLabel(k)}`);
      saved[k] = v;
    }
    ctx.settings.set('hrm.self_edit_policy', saved, req.user.id);
    audit.log(req, 'hrm.edit_policy', 'settings', null, 'Cập nhật quy định tự cập nhật thông tin hồ sơ', saved);
    res.json({ ok: true, policy: svc.policy() });
  }));

  void inList;
}

module.exports = { extend, routes, KINDS, ACTIONS, STATUS };
