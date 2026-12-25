'use strict';
/**
 * Đề xuất – các chức năng mở rộng đợt 3:
 *  - Liên kết đề xuất với đề xuất / công việc / phiếu quy trình (hai chiều, hiển thị cả ở phía bên kia)
 *  - Chuyển đề xuất sang loại khác có ánh xạ trường
 *  - Mẫu in Word (.docx) theo loại (nhiều mẫu, biến trường, luồng duyệt, bảng lặp dòng, mã QR); tùy chọn chỉ in khi đã duyệt
 *  - Trình ký điện tử từ tệp đã khóa của đề xuất (ctx.esignService), "Ký và chấp thuận"
 *  - Nhãn theo nhóm đề xuất; xuất Excel từng nhóm, mỗi trạng thái một sheet
 *  - Đọc bảng từ Excel/CSV cho trường bảng; tra "Từ bảng dữ liệu" (ctx.tablesService)
 */
const { ah, validate, badRequest, forbidden, notFound, toInt, now, today, unaccent } = require('../../core/http');
const F = require('./fields');
const K = require('./fieldkit');
const PK = require('./printkit');
const { buildXlsx } = require('../../lib/xlsx');
const { parseJson, PERM, STATUS } = require('./service');

const LINK_TYPES = { request: 'Đề xuất', task: 'Công việc', workflow_job: 'Phiếu quy trình' };
const LABEL_COLORS = ['blue', 'green', 'orange', 'red', 'violet', 'cyan', 'gray'];
const has = (db, table) => !!db.get(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?`, table);
const fmtDT = (s) => (s ? `${String(s).slice(11, 16)} ${String(s).slice(8, 10)}/${String(s).slice(5, 7)}/${String(s).slice(0, 4)}` : '');
const fmtD = (s) => (s ? `${String(s).slice(8, 10)}/${String(s).slice(5, 7)}/${String(s).slice(0, 4)}` : '');

// =====================================================================================================================
// Liên kết
// =====================================================================================================================
function targetInfo(ctx, user, type, id) {
  const { db, entities } = ctx;
  let row = null;
  try {
    if (type === 'request') row = db.get(`SELECT id, code, counter_label, title, status FROM req_requests WHERE id = ? AND deleted_at IS NULL`, id);
    else if (type === 'task' && has(db, 'tasks')) row = db.get(`SELECT id, title, status FROM tasks WHERE id = ? AND deleted_at IS NULL`, id);
    else if (type === 'workflow_job' && has(db, 'wf_jobs')) row = db.get(`SELECT id, code, counter_no, title, status FROM wf_jobs WHERE id = ? AND deleted_at IS NULL`, id);
  } catch (_) { row = null; }
  if (!row) return null;
  const can = entities.canView(user, type, id);
  const def = entities.get(type);
  const link = def && def.link ? def.link(id) : null;
  // Không xem được mục liên kết → chỉ id + cờ; KHÔNG trả mã, số, tiêu đề, trạng thái thật (code giữ khóa = null cho giao diện).
  if (!can) return { id, type, type_label: LINK_TYPES[type], hidden: true, can_view: false, code: null, title: `${LINK_TYPES[type]} (không có quyền xem)` };
  return {
    id, type, type_label: LINK_TYPES[type], code: row.code || null, number: row.counter_label || row.counter_no || null, title: row.title, status: row.status, link,
  };
}
function canLinkFrom(ctx, svc, user, r) {
  if (!r || !svc.canView(user, r)) return false;
  if (r.status === 'draft') return r.requester_id === user.id || ctx.rbac.isAdmin(user);
  return true;
}
function addLink(ctx, svc, user, r, type, targetId, note, { silent = false } = {}) {
  const { db } = ctx;
  if (!LINK_TYPES[type]) throw badRequest('Loại liên kết không hợp lệ');
  if (!targetId) throw badRequest('Chọn mục cần liên kết');
  if (type === 'request' && targetId === r.id) throw badRequest('Không liên kết đề xuất với chính nó');
  const info = targetInfo(ctx, user, type, targetId);
  if (!info) throw notFound(`Không tìm thấy ${LINK_TYPES[type].toLowerCase()} #${targetId}`);
  if (info.hidden) throw forbidden(`Bạn không có quyền xem ${LINK_TYPES[type].toLowerCase()} này`);
  const dup = db.get('SELECT 1 FROM req_links WHERE request_id = ? AND target_type = ? AND target_id = ?', r.id, type, targetId)
    || (type === 'request' && db.get(`SELECT 1 FROM req_links WHERE request_id = ? AND target_type = 'request' AND target_id = ?`, targetId, r.id));
  if (dup) throw badRequest('Đã có liên kết này');
  const id = db.insert('req_links', { request_id: r.id, target_type: type, target_id: targetId, note: note ? String(note).slice(0, 500) : null, created_by: user.id, created_at: now() });
  const label = `${info.code ? `${info.code} ` : ''}${info.title}`;
  svc.hist(r.id, user.id, 'link', `liên kết ${LINK_TYPES[type].toLowerCase()} ${label}`);
  if (type === 'request') svc.hist(targetId, user.id, 'link', `được liên kết với đề xuất ${r.code || ''} ${r.title}`);
  if (type === 'workflow_job' && ctx.workflowService && typeof ctx.workflowService.hist === 'function') {
    try { ctx.workflowService.hist(targetId, user.id, 'link', `được liên kết với đề xuất ${r.code || ''} ${r.title}`); } catch (_) { /* bỏ qua */ }
  }
  if (!silent && type === 'request') {
    const o = svc.get(targetId);
    if (o && o.requester_id !== user.id) svc.notifyReq(o, [o.requester_id], `${user.full_name} liên kết đề xuất của bạn với ${r.code || 'đề xuất'} ${r.title}`, note, user.id);
  }
  return id;
}
/** Liên kết của một đề xuất (cả chiều xuôi và ngược). */
function linksOf(ctx, user, rid) {
  const { db } = ctx;
  const rows = db.all(`SELECT l.*, 'out' AS dir FROM req_links l WHERE l.request_id = ?
                       UNION ALL SELECT l.*, 'in' AS dir FROM req_links l WHERE l.target_type = 'request' AND l.target_id = ? ORDER BY id`, rid, rid);
  const nameOf = (uid) => (db.get('SELECT full_name FROM users WHERE id = ?', uid) || {}).full_name || '';
  return rows.map((l) => {
    const type = l.dir === 'out' ? l.target_type : 'request';
    const tid = l.dir === 'out' ? l.target_id : l.request_id;
    const t = targetInfo(ctx, user, type, tid);
    if (!t) return null;
    return { id: l.id, dir: l.dir, note: l.note, created_by: l.created_by, created_by_name: nameOf(l.created_by), created_at: l.created_at, target: t };
  }).filter(Boolean);
}
/** Đề xuất liên kết tới một mục khác (dùng ở phiếu quy trình, công việc): [{ link_id, note, request }]. */
function linksForTarget(ctx, svc, user, type, id) {
  const { db } = ctx;
  return db.all('SELECT * FROM req_links WHERE target_type = ? AND target_id = ? ORDER BY id', type, id).map((l) => {
    const r = svc.get(l.request_id);
    if (!r) return null;
    const can = svc.canView(user, r);
    return {
      link_id: l.id, note: l.note, created_at: l.created_at,
      request: can ? { id: r.id, code: r.code, counter_label: r.counter_label, title: r.title, status: r.status, status_label: STATUS[r.status], type_name: r.type_name }
        : { id: r.id, code: null, hidden: true, title: 'Đề xuất (không có quyền xem)' },
    };
  }).filter(Boolean);
}

// =====================================================================================================================
// Ký điện tử
// =====================================================================================================================
function esignDocsOf(ctx, user, rid) {
  const { db } = ctx;
  if (!has(db, 'esign_docs')) return [];
  const S = { pending: 'Chờ ký', completed: 'Hoàn thành', rejected: 'Đã từ chối', voided: 'Đã vô hiệu' };
  const SS = { waiting: 'Chưa đến lượt', pending: 'Đến lượt', signed: 'Đã ký', approved: 'Đã xác nhận', rejected: 'Từ chối', skipped: 'Không thực hiện' };
  return db.all(`SELECT id, code, title, status, source_file_id, created_by, created_at, completed_at, final_file_id FROM esign_docs
                 WHERE source_type = 'request' AND source_id = ? AND deleted_at IS NULL ORDER BY id`, rid).map((d) => {
    const signers = db.all(`SELECT s.user_id, s.role, s.status, s.acted_at, u.full_name FROM esign_signers s LEFT JOIN users u ON u.id = s.user_id
                            WHERE s.doc_id = ? ORDER BY s.step, s.id`, d.id);
    const mine = signers.find((s) => s.user_id === user.id);
    return {
      ...d, status_label: S[d.status] || d.status, link: `/esign/${d.id}`,
      signers: signers.map((s) => ({ user_id: s.user_id, name: s.full_name, role: s.role, status: s.status, status_label: SS[s.status] || s.status, acted_at: s.acted_at })),
      my_turn: !!(mine && mine.status === 'pending' && d.status === 'pending' && mine.role !== 'approve'),
      my_confirm: !!(mine && mine.status === 'pending' && d.status === 'pending' && mine.role === 'approve'),
    };
  });
}

// =====================================================================================================================
// Mẫu in Word
// =====================================================================================================================
function printVars(type) {
  const vars = [
    ['ma', 'Mã đề xuất'], ['so_phieu', 'Số phiếu (bộ đếm)'], ['ma_tra_cuu', 'Mã tra cứu'], ['tieu_de', 'Tiêu đề'], ['loai', 'Loại đề xuất'],
    ['nhom', 'Nhóm đề xuất'], ['trang_thai', 'Trạng thái'], ['khan', 'Mức độ khẩn'], ['nguoi_tao', 'Người đề xuất'], ['chuc_danh_nguoi_tao', 'Chức danh người đề xuất'],
    ['phong', 'Phòng/tổ người đề xuất'], ['ngay_lap', 'Ngày lập'], ['ngay_gui', 'Ngày gửi'], ['ngay_ket_thuc', 'Ngày kết thúc (duyệt / từ chối)'],
    ['y_kien_ket_luan', 'Ý kiến kết luận (từ chối / trả lại)'], ['nguoi_duyet_cuoi', 'Người phê duyệt cuối'], ['chuc_danh_nguoi_duyet_cuoi', 'Chức danh người phê duyệt cuối'],
    ['lien_ket', 'Đường dẫn tới đề xuất'], ['ma_qr', 'Ảnh mã QR dẫn tới đề xuất (đặt trong một ô riêng)'], ['ngay_in', 'Ngày giờ in'],
    ['ngay', 'Ngày (số)'], ['thang', 'Tháng'], ['nam', 'Năm'], ['co_quan', 'Tên cơ quan'], ['co_quan_cap_tren', 'Cơ quan cấp trên'],
    ['#luong_duyet', 'Lặp dòng luồng duyệt: {{buoc}} {{ten_buoc}} {{nguoi_duyet}} {{chuc_danh}} {{ket_qua}} {{y_kien}} {{thoi_gian}}'],
  ].map(([v, l]) => ({ var: v, label: l, group: 'Chung' }));
  for (const f of (type && type.fields) || []) {
    if (f.type === 'title') continue;
    const g = f.approver_step ? 'Trường người duyệt' : 'Trường biểu mẫu';
    if (f.type === 'table') {
      vars.push({ var: `#${f.key}`, label: `${f.label} (lặp dòng: ${(f.columns || []).map((c) => `{{${c.key}}}`).join(' ')})`, group: g });
      vars.push({ var: `${f.key}_so_dong`, label: `${f.label}: số dòng`, group: g });
      for (const c of f.columns || []) if (['number', 'money'].includes(c.type)) vars.push({ var: `${f.key}_tong_${c.key}`, label: `${f.label}: tổng cột ${c.label}`, group: g });
      continue;
    }
    vars.push({ var: f.key, label: f.label, group: g });
    if (f.type === 'money' || (f.type === 'formula' && f.format === 'money')) vars.push({ var: `${f.key}_bang_chu`, label: `${f.label} (bằng chữ)`, group: g });
  }
  return vars;
}
function buildPrintData(ctx, svc, r, type, user, baseUrl = '') {
  const { db, settings } = ctx;
  const fields = parseJson(r.fields, []);
  const data = parseJson(r.data, {});
  const u = db.get(`SELECT u.full_name, u.title, p.name AS position_name, d.name AS dept FROM users u LEFT JOIN positions p ON p.id = u.position_id
                    LEFT JOIN departments d ON d.id = u.department_id WHERE u.id = ?`, r.requester_id) || {};
  const steps = db.all('SELECT * FROM req_steps WHERE request_id = ? AND round = ? ORDER BY step_no', r.id, r.round);
  const appr = db.all(`SELECT a.*, u.full_name, u.title, p.name AS position_name, ab.full_name AS acted_name FROM req_approvers a
                       LEFT JOIN users u ON u.id = a.user_id LEFT JOIN positions p ON p.id = u.position_id LEFT JOIN users ab ON ab.id = a.acted_by
                       WHERE a.request_id = ? ORDER BY a.id`, r.id);
  const AS = svc.APPROVER_STATUS || {};
  const flow = [];
  for (const s of steps) {
    if (s.status === 'skipped') continue;
    for (const a of appr.filter((x) => x.step_id === s.id && x.status !== 'skipped')) {
      flow.push({
        buoc: s.step_no, ten_buoc: s.name, nguoi_duyet: a.acted_by && a.acted_by !== a.user_id ? `${a.acted_name} (thay mặt ${a.full_name})` : a.full_name,
        chuc_danh: a.title || a.position_name || '', ket_qua: AS[a.status] || a.status, y_kien: a.note || '', thoi_gian: fmtDT(a.acted_at),
      });
    }
  }
  const last = [...appr].reverse().find((a) => a.status === 'approved');
  const fileName = (id) => (db.get('SELECT original_name FROM files WHERE id = ? AND deleted_at IS NULL', id) || {}).original_name || '';
  const t = now();
  const link = (ctx.mail && ctx.mail.linkFor && ctx.mail.linkFor(`/requests/${r.id}`)) || `${baseUrl}/#/requests/${r.id}`;
  const out = {
    ma: r.code || '', so_phieu: r.counter_label || '', ma_tra_cuu: `${r.code || `ĐX#${r.id}`}${r.counter_label ? ` (số ${r.counter_label})` : ''}`,
    tieu_de: r.title, loai: r.type_name || '', nhom: (type && type.group_name) || '', trang_thai: STATUS[r.status] || r.status, khan: r.urgent ? 'Khẩn' : '',
    nguoi_tao: u.full_name || '', chuc_danh_nguoi_tao: u.title || u.position_name || '', phong: u.dept || '',
    ngay_lap: fmtD(r.created_at), ngay_gui: fmtDT(r.submitted_at), ngay_ket_thuc: fmtDT(r.decided_at), y_kien_ket_luan: r.decided_note || '',
    nguoi_duyet_cuoi: last ? (last.acted_by && last.acted_by !== last.user_id ? `${last.acted_name} (thay mặt ${last.full_name})` : last.full_name) : '',
    chuc_danh_nguoi_duyet_cuoi: last ? last.title || last.position_name || '' : '',
    luong_duyet: flow, lien_ket: link, ngay_in: fmtDT(t), ngay: t.slice(8, 10), thang: t.slice(5, 7), nam: t.slice(0, 4),
    co_quan: settings.get('org.name', 'Ban Quản lý dự án đầu tư xây dựng phường Bình Quới'), co_quan_cap_tren: settings.get('org.parent', 'Ủy ban nhân dân phường Bình Quới'),
  };
  for (const f of fields) {
    if (f.type === 'title') continue;
    const v = data[f.key];
    if (f.type === 'table') {
      const rows = Array.isArray(v) ? v : [];
      out[f.key] = rows.map((row) => Object.fromEntries((f.columns || []).map((c) => [c.key, F.cellText(c, row[c.key])])));
      out[`${f.key}_so_dong`] = rows.length;
      const tot = K.tableTotals(f, rows);
      for (const c of f.columns || []) if (tot[c.key] !== undefined) out[`${f.key}_tong_${c.key}`] = F.cellText(c, tot[c.key]);
      continue;
    }
    out[f.key] = F.formatValue(f, v, svc.nameOf, fileName);
    if (f.type === 'money' || (f.type === 'formula' && f.format === 'money')) out[`${f.key}_bang_chu`] = v === null || v === undefined || v === '' ? '' : K.moneyWords(v);
  }
  return { data: out, qrText: link.startsWith('/') ? `${out.ma_tra_cuu}` : link, lookup: out.ma_tra_cuu };
}

// =====================================================================================================================
// Bổ sung dữ liệu chi tiết đề xuất
// =====================================================================================================================
function decorateDetail(ctx, svc, me, x, out, { type: t, actor }) {
  const { db, rbac } = ctx;
  const fields = out.fields || [];
  // Tệp của trường "nhiều tệp"
  const ids = [];
  for (const f of fields) if (f.type === 'files' && Array.isArray(out.data[f.key])) ids.push(...out.data[f.key].map(Number).filter(Number.isInteger));
  out.files_meta = {};
  if (ids.length) db.all(`SELECT id, original_name, size, mime FROM files WHERE deleted_at IS NULL AND id IN (${ids.map(() => '?').join(',')})`, ...ids).forEach((f) => { out.files_meta[f.id] = f; });
  // Trường người duyệt của bước hiện tại (chỉ người đang đến lượt)
  const cur = svc.currentStep(x);
  out.current_step_key = cur ? cur.step_key : null;
  out.approver_fields = actor && cur ? svc.approverFieldsOf(x, cur).map((f) => f.key) : [];
  out.sla_overrides = parseJson(x.sla_overrides, {});
  out.sla_editable = !!(t && t.sla_editable);
  out.links = linksOf(ctx, me, x.id);
  // Nhãn
  out.group_name = t ? t.group_name || '' : '';
  out.labels = db.all(`SELECT l.id, l.name, l.color, l.group_name FROM req_request_labels rl JOIN req_labels l ON l.id = rl.label_id
                       WHERE rl.request_id = ? AND l.deleted_at IS NULL ORDER BY l.sort_order, l.name`, x.id);
  // Ký điện tử
  out.locked_files = db.all('SELECT file_id, locked_by, locked_at FROM req_locked_files WHERE request_id = ?', x.id);
  out.esign_docs = esignDocsOf(ctx, me, x.id);
  // Mẫu in
  out.print_templates = db.all('SELECT id, name, description FROM req_print_templates WHERE type_id = ? AND deleted_at IS NULL AND is_active = 1 ORDER BY sort_order, id', x.type_id);
  out.print_approved_only = !!(t && t.print_approved_only);
  const isReq = x.requester_id === me.id;
  const admin = rbac.isAdmin(me);
  const involved = isReq || admin || svc.isApproverAny(x.id, me.id);
  const esignOk = !!(ctx.esignService && typeof ctx.esignService.createFromFile === 'function') && rbac.can(me, 'esign.use');
  Object.assign(out.perm, {
    transfer_step: x.status === 'pending' && (!!actor || rbac.can(me, PERM.types)),
    link: canLinkFrom(ctx, svc, me, x),
    convert: (isReq || admin) && !['cancelled'].includes(x.status),
    labels: x.status !== 'draft' && (involved || rbac.can(me, PERM.types)),
    lock_files: involved && !['draft', 'cancelled'].includes(x.status),
    esign: esignOk && (isReq || svc.isApproverAny(x.id, me.id)) && !['draft', 'cancelled', 'invalidated'].includes(x.status),
    print: x.status !== 'draft' && (!out.print_approved_only || x.status === 'approved'),
  });
}

// =====================================================================================================================
// Routes
// =====================================================================================================================
function routes(r, ctx, svc, { loadReq, listQuery }) {
  const { db, rbac, audit, files } = ctx;
  const T = () => now();
  const isNum = (req, res, next, v) => (/^\d+$/.test(v) ? next() : next('route'));
  r.param('lid', isNum); r.param('pid', isNum); r.param('fid', isNum); r.param('did', isNum);
  const canManage = (u) => rbac.can(u, PERM.types);

  // ------------------------------------------------------------------ Liên kết
  r.get('/:id/links', (req, res) => { const x = loadReq(req); res.json(linksOf(ctx, req.user, x.id)); });
  r.post('/:id/links', ah(async (req, res) => {
    const x = loadReq(req);
    if (!canLinkFrom(ctx, svc, req.user, x)) throw forbidden('Bạn không được liên kết đề xuất này');
    const d = validate(req.body, { target_type: { type: 'enum', values: Object.keys(LINK_TYPES), required: true, label: 'Loại liên kết' },
      target_id: { type: 'int', required: true, label: 'Mục liên kết' }, note: { type: 'string', max: 500 } });
    const id = svc.tx(() => addLink(ctx, svc, req.user, x, d.target_type, d.target_id, d.note));
    audit.log(req, 'request.link', 'request', x.id, `Liên kết đề xuất ${x.code || x.title} với ${LINK_TYPES[d.target_type].toLowerCase()} #${d.target_id}`);
    res.json({ id });
  }));
  r.delete('/:id/links/:lid', ah(async (req, res) => {
    const x = loadReq(req);
    const l = db.get(`SELECT * FROM req_links WHERE id = ? AND (request_id = ? OR (target_type = 'request' AND target_id = ?))`, toInt(req.params.lid), x.id, x.id);
    if (!l) throw notFound('Không tìm thấy liên kết');
    const owner = svc.get(l.request_id);
    if (!(l.created_by === req.user.id || rbac.isAdmin(req.user) || x.requester_id === req.user.id || (owner && owner.requester_id === req.user.id))) throw forbidden('Chỉ người tạo liên kết hoặc người đề xuất được bỏ liên kết');
    svc.tx(() => { db.run('DELETE FROM req_links WHERE id = ?', l.id); svc.hist(x.id, req.user.id, 'unlink', `bỏ liên kết ${LINK_TYPES[l.target_type].toLowerCase()} #${l.request_id === x.id ? l.target_id : l.request_id}`); });
    audit.log(req, 'request.unlink', 'request', x.id, `Bỏ liên kết của đề xuất ${x.code || x.title}`);
    res.json({ ok: true });
  }));
  /** Tìm mục để liên kết: đề xuất / công việc / phiếu quy trình người dùng được xem. */
  r.get('/link-search', (req, res) => {
    const type = String(req.query.type || 'request'); const q = String(req.query.q || '').trim().slice(0, 100);
    const like = `%${q}%`;
    let rows = [];
    if (type === 'request') {
      const vis = svc.visibleWhere(req.user);
      rows = db.all(`SELECT r.id, r.code, r.title, r.status FROM req_requests r WHERE r.deleted_at IS NULL AND r.status <> 'draft' AND ${vis.where}
                     AND (r.code LIKE ? OR r.title LIKE ? OR r.counter_label LIKE ?) ORDER BY r.id DESC LIMIT 20`, ...vis.params, like, like, like)
        .map((x) => ({ id: x.id, label: `${x.code || ''} ${x.title}`.trim(), status: STATUS[x.status] }));
    } else if (type === 'workflow_job' && has(db, 'wf_jobs') && ctx.workflowService && ctx.workflowService.visibleWhere) {
      const vis = ctx.workflowService.visibleWhere(req.user);
      rows = db.all(`SELECT j.id, j.code, j.counter_no, j.title FROM wf_jobs j WHERE j.deleted_at IS NULL AND ${vis.where}
                     AND (j.code LIKE ? OR j.title LIKE ? OR j.counter_no LIKE ?) ORDER BY j.id DESC LIMIT 20`, ...vis.params, like, like, like)
        .map((x) => ({ id: x.id, label: `${x.code}${x.counter_no ? ` (số ${x.counter_no})` : ''} ${x.title}` }));
    } else if (type === 'task' && has(db, 'tasks')) {
      rows = db.all(`SELECT id, title FROM tasks WHERE deleted_at IS NULL AND (title LIKE ? OR CAST(id AS TEXT) = ?) ORDER BY id DESC LIMIT 60`, like, q)
        .filter((x) => ctx.entities.canView(req.user, 'task', x.id)).slice(0, 20).map((x) => ({ id: x.id, label: `#${x.id} ${x.title}` }));
    }
    res.json(rows);
  });

  // ------------------------------------------------------------------ Chuyển loại đề xuất
  function suggestMapping(srcFields, dst) {
    const out = {};
    for (const f of dst.fields) {
      if (['title', 'formula'].includes(f.type)) continue;
      const s = srcFields.find((x) => x.key === f.key && x.type !== 'title') || srcFields.find((x) => x.type !== 'title' && unaccent(x.label) === unaccent(f.label));
      out[f.key] = s ? s.key : null;
    }
    return out;
  }
  r.get('/:id/convert-preview', (req, res) => {
    const x = loadReq(req);
    const dst = svc.getType(toInt(req.query.type_id));
    if (!dst || !dst.is_active) throw notFound('Không tìm thấy loại đề xuất đích');
    const src = parseJson(x.fields, []);
    res.json({ target: { id: dst.id, name: dst.name, fields: dst.fields.filter((f) => !['title', 'formula'].includes(f.type)) },
      source_fields: src.filter((f) => !['title'].includes(f.type)), mapping: suggestMapping(src, dst),
      mode: ['draft', 'returned'].includes(x.status) ? 'inplace' : 'copy' });
  });
  r.post('/:id/convert', ah(async (req, res) => {
    const x = loadReq(req);
    if (x.requester_id !== req.user.id && !rbac.isAdmin(req.user)) throw forbidden('Chỉ người đề xuất được chuyển loại đề xuất');
    if (x.status === 'cancelled') throw badRequest('Đề xuất đã hủy');
    const body = validate(req.body, { type_id: { type: 'int', required: true, label: 'Loại đề xuất đích' }, mapping: { type: 'json' }, title: { type: 'string', max: 500 } });
    const dst = svc.getType(body.type_id);
    if (!dst || !dst.is_active) throw badRequest('Loại đề xuất đích không tồn tại hoặc đã ngừng sử dụng');
    if (dst.id === x.type_id) throw badRequest('Đề xuất đã thuộc loại này');
    const requester = x.requester_id === req.user.id ? req.user : rbac.loadUser(x.requester_id);
    if (!svc.canUseType(requester, dst)) throw forbidden(`Người đề xuất không thuộc phạm vi được sử dụng loại “${dst.name}”`);
    const src = parseJson(x.fields, []); const srcData = parseJson(x.data, {});
    const mapping = body.mapping && typeof body.mapping === 'object' ? body.mapping : suggestMapping(src, dst);
    const inplace = ['draft', 'returned'].includes(x.status);
    const raw = {}; const copied = [];
    for (const f of dst.fields) {
      const sk = mapping[f.key];
      if (!sk) continue;
      const sf = src.find((y) => y.key === sk);
      if (!sf) continue;
      if (!inplace && (f.type === 'files' || sf.type === 'files')) continue; // tệp thuộc đề xuất gốc — không sao chép sang bản mới
      const v = K.convertValue(sf, f, srcData[sk], svc.nameOf);
      if (v === undefined) continue;
      try { raw[f.key] = F.cleanValue(f, v, db, { draft: true, tables: ctx.tablesService }); copied.push(f.label); } catch (_) { /* bỏ giá trị không hợp lệ */ }
    }
    const data = F.validateData(dst.fields, raw, db, { draft: true, only: () => true, tables: ctx.tablesService });
    const result = svc.tx(() => {
      if (inplace) {
        db.update('req_requests', x.id, { type_id: dst.id, type_name: dst.name, fields: JSON.stringify(dst.fields), data: JSON.stringify(data),
          approver_choices: '{}', sla_overrides: '{}', title: body.title || x.title, updated_at: T() });
        db.run('DELETE FROM req_request_labels WHERE request_id = ?', x.id);
        svc.hist(x.id, req.user.id, 'convert', `chuyển loại đề xuất từ “${x.type_name}” sang “${dst.name}”${copied.length ? `; giữ dữ liệu: ${copied.join(', ')}` : ''}`);
        return { id: x.id, mode: 'inplace' };
      }
      const id = db.insert('req_requests', {
        type_id: dst.id, type_name: dst.name, fields: JSON.stringify(dst.fields), title: body.title || x.title, data: JSON.stringify(data),
        approver_choices: '{}', sla_overrides: '{}', urgent: x.urgent, requester_id: x.requester_id, department_id: x.department_id, status: 'draft', round: 0,
        created_by: req.user.id, created_at: T(), updated_at: T(),
      });
      svc.setFollowers(id, svc.followerIds(x.id), x.requester_id);
      db.insert('req_links', { request_id: id, target_type: 'request', target_id: x.id, note: 'Chuyển loại đề xuất', created_by: req.user.id, created_at: T() });
      svc.hist(id, req.user.id, 'create', `lập đề xuất “${dst.name}” chuyển từ đề xuất ${x.code || ''} (${x.type_name})${copied.length ? `; sao chép: ${copied.join(', ')}` : ''}`);
      svc.hist(x.id, req.user.id, 'convert', `tạo đề xuất nháp loại “${dst.name}” từ đề xuất này`);
      return { id, mode: 'copy' };
    });
    audit.log(req, 'request.convert', 'request', x.id, `Chuyển loại đề xuất ${x.code || x.title} sang “${dst.name}” (${result.mode === 'inplace' ? 'giữ nguyên đề xuất' : `tạo nháp #${result.id}`})`, { copied });
    res.json({ ...result, copied });
  }));

  // ------------------------------------------------------------------ Nhãn theo nhóm đề xuất
  r.get('/labels', (req, res) => {
    const g = req.query.group !== undefined ? String(req.query.group) : null;
    const rows = db.all(`SELECT l.*, (SELECT COUNT(*) FROM req_request_labels rl WHERE rl.label_id = l.id) AS used FROM req_labels l
                         WHERE l.deleted_at IS NULL ${g !== null ? 'AND (l.group_name = ? OR l.group_name = \'\')' : ''} ORDER BY l.group_name, l.sort_order, l.name`, ...(g !== null ? [g] : []));
    res.json(rows);
  });
  const labelSchema = { group_name: { type: 'string', max: 100 }, name: { type: 'string', required: true, max: 60, label: 'Tên nhãn' },
    color: { type: 'enum', values: LABEL_COLORS, label: 'Màu nhãn' }, sort_order: { type: 'int' } };
  r.post('/labels', ah(async (req, res) => {
    if (!canManage(req.user)) throw forbidden('Chỉ người quản lý loại đề xuất được tạo nhãn');
    const d = validate(req.body, labelSchema);
    const g = d.group_name || '';
    const lc = (x) => String(x).toLocaleLowerCase('vi').normalize('NFC');
    if (db.all('SELECT name FROM req_labels WHERE deleted_at IS NULL AND group_name = ?', g).some((x) => lc(x.name) === lc(d.name))) throw badRequest('Nhãn đã có trong nhóm này');
    const id = db.insert('req_labels', { group_name: g, name: d.name, color: d.color || 'blue', sort_order: d.sort_order || 0, created_by: req.user.id, created_at: T() });
    audit.log(req, 'request_label.create', 'request_label', id, `Tạo nhãn đề xuất “${d.name}”${g ? ` (nhóm ${g})` : ''}`);
    res.json({ id });
  }));
  r.put('/labels/:lid', ah(async (req, res) => {
    if (!canManage(req.user)) throw forbidden('Chỉ người quản lý loại đề xuất được sửa nhãn');
    const l = db.get('SELECT * FROM req_labels WHERE id = ? AND deleted_at IS NULL', toInt(req.params.lid));
    if (!l) throw notFound('Không tìm thấy nhãn');
    const d = validate(req.body, labelSchema, { partial: true });
    if (d.group_name !== undefined) d.group_name = d.group_name || '';
    db.update('req_labels', l.id, d);
    audit.log(req, 'request_label.update', 'request_label', l.id, `Sửa nhãn đề xuất “${d.name || l.name}”`);
    res.json({ ok: true });
  }));
  r.delete('/labels/:lid', ah(async (req, res) => {
    if (!canManage(req.user)) throw forbidden('Chỉ người quản lý loại đề xuất được xóa nhãn');
    const l = db.get('SELECT * FROM req_labels WHERE id = ? AND deleted_at IS NULL', toInt(req.params.lid));
    if (!l) throw notFound('Không tìm thấy nhãn');
    db.tx(() => { db.update('req_labels', l.id, { deleted_at: T() }); db.run('DELETE FROM req_request_labels WHERE label_id = ?', l.id); });
    audit.log(req, 'request_label.delete', 'request_label', l.id, `Xóa nhãn đề xuất “${l.name}”`);
    res.json({ ok: true });
  }));
  r.put('/:id/labels', ah(async (req, res) => {
    const x = loadReq(req);
    const involved = x.requester_id === req.user.id || rbac.isAdmin(req.user) || svc.isApproverAny(x.id, req.user.id) || canManage(req.user);
    if (x.status === 'draft' || !involved) throw forbidden('Chỉ người đề xuất, người duyệt hoặc người quản lý loại đề xuất được gắn nhãn');
    const { label_ids: ids } = validate(req.body, { label_ids: { type: 'array', of: 'int', required: true, label: 'Nhãn' } });
    const t = svc.getType(x.type_id);
    const g = t ? t.group_name || '' : '';
    const ok = [...new Set(ids)].filter((id) => db.get(`SELECT 1 FROM req_labels WHERE id = ? AND deleted_at IS NULL AND (group_name = ? OR group_name = '')`, id, g));
    if (ok.length !== [...new Set(ids)].length) throw badRequest('Có nhãn không thuộc nhóm của đề xuất');
    if (ok.length > 10) throw badRequest('Mỗi đề xuất tối đa 10 nhãn');
    svc.tx(() => {
      db.run('DELETE FROM req_request_labels WHERE request_id = ?', x.id);
      for (const id of ok) db.run('INSERT OR IGNORE INTO req_request_labels (request_id, label_id, created_by, created_at) VALUES (?, ?, ?, ?)', x.id, id, req.user.id, T());
      const names = ok.map((id) => db.value('SELECT name FROM req_labels WHERE id = ?', id));
      svc.hist(x.id, req.user.id, 'labels', names.length ? `gắn nhãn: ${names.join(', ')}` : 'bỏ toàn bộ nhãn');
    });
    audit.log(req, 'request.labels', 'request', x.id, `Gắn nhãn đề xuất ${x.code || x.title}`, { label_ids: ok });
    res.json({ ok: true, label_ids: ok });
  }));

  // ------------------------------------------------------------------ Xuất Excel theo nhóm (mỗi trạng thái một sheet)
  r.get('/export-group', (req, res) => {
    const category = req.query.category !== undefined ? String(req.query.category) : '';
    const from = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.from || '')) ? req.query.from : '';
    const to = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.to || '')) ? req.query.to : '';
    const { where, params } = listQuery(req.user, { scope: req.query.scope || '', category: category || undefined, from, to, label_id: req.query.label_id });
    const rows = db.all(`SELECT r.*, u.full_name AS requester_name, d.name AS department_name, s.name AS step_name
                         FROM req_requests r LEFT JOIN users u ON u.id = r.requester_id LEFT JOIN departments d ON d.id = r.department_id
                         LEFT JOIN req_steps s ON s.id = r.current_step_id WHERE ${where} AND r.status <> 'draft'
                         ORDER BY COALESCE(r.submitted_at, r.created_at) DESC LIMIT 20000`, ...params);
    const types = db.all(`SELECT id, fields FROM req_types WHERE deleted_at IS NULL ${category ? 'AND group_name = ?' : ''}`, ...(category ? [category] : []));
    // Hợp các trường của các loại trong nhóm (theo tên trường)
    const fcols = []; const seen = new Set();
    for (const t of types) for (const f of parseJson(t.fields, [])) {
      if (f.type === 'title') continue;
      const k = unaccent(f.label);
      if (seen.has(k)) continue;
      seen.add(k); fcols.push(f);
    }
    const labelsOf = (rid) => db.all(`SELECT l.name FROM req_request_labels rl JOIN req_labels l ON l.id = rl.label_id WHERE rl.request_id = ? AND l.deleted_at IS NULL`, rid).map((x) => x.name).join(', ');
    const fileName = (id) => (db.get('SELECT original_name FROM files WHERE id = ?', id) || {}).original_name || '';
    const val = (x, f) => {
      const fs = parseJson(x.fields, []);
      const own = fs.find((y) => unaccent(y.label) === unaccent(f.label));
      if (!own) return '';
      return F.formatValue(own, parseJson(x.data, {})[own.key], svc.nameOf, fileName);
    };
    const columns = [
      { label: 'Mã đề xuất', key: 'code', type: 'text' }, { label: 'Số phiếu', key: 'counter_label', type: 'text' }, { label: 'Loại đề xuất', key: 'type_name' },
      { label: 'Tiêu đề', key: 'title' }, { label: 'Người đề xuất', key: 'requester_name' }, { label: 'Phòng', key: 'department_name' },
      { label: 'Ngày gửi', key: 'submitted_at', type: 'date' }, { label: 'Bước hiện tại', value: (x) => (x.status === 'pending' ? x.step_name || '' : '') },
      { label: 'Ngày kết thúc', key: 'decided_at', type: 'date' }, { label: 'Ý kiến / lý do', key: 'decided_note' }, { label: 'Khẩn', value: (x) => (x.urgent ? 'Có' : '') },
      { label: 'Nhãn', value: (x) => labelsOf(x.id) },
      ...fcols.map((f) => ({ label: f.label, value: (x) => val(x, f), type: 'text' })),
    ];
    const used = new Set();
    const sheets = Object.entries(STATUS).filter(([k]) => k !== 'draft').map(([k, label]) => {
      let name = label.slice(0, 31); while (used.has(name)) name = `${name.slice(0, 28)}_${used.size}`; used.add(name);
      return { name, columns, rows: rows.filter((x) => x.status === k) };
    });
    const buf = buildXlsx(sheets);
    const fname = `de-xuat-${category ? unaccent(category).replace(/[^a-z0-9]+/g, '-') : 'tat-ca'}-${today()}.xlsx`;
    audit.log(req, 'request.export_group', 'request', null, `Xuất Excel đề xuất nhóm “${category || 'tất cả'}” (${rows.length} đề xuất)`);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(fname)}`);
    res.send(buf);
  });

  // ------------------------------------------------------------------ Trường bảng: đọc từ Excel / CSV; "Từ bảng dữ liệu"
  r.post('/table-parse', ah(async (req, res) => {
    const d = validate(req.body, { name: { type: 'string', max: 255 }, data: { type: 'string', required: true, max: 4500000, label: 'Nội dung tệp' }, columns: { type: 'json', required: true } });
    if (!/\.(xlsx|csv|txt)$/i.test(d.name || '')) throw badRequest('Chỉ nhận tệp Excel (.xlsx) hoặc CSV');
    const cols = K.normColumns(d.columns, 'Bảng');
    let buf;
    try { buf = Buffer.from(d.data, 'base64'); } catch (_) { throw badRequest('Nội dung tệp không hợp lệ'); }
    const p = K.parseTableFile(buf, d.name, cols);
    const rows = K.cleanTable({ label: 'Bảng', columns: cols, max_rows: 500 }, p.rows, { draft: true });
    res.json({ rows, warnings: p.warnings, total: rows.length });
  }));
  r.get('/table-options', ah(async (req, res) => {
    if (!ctx.tablesService || typeof ctx.tablesService.options !== 'function') return res.json([]);
    const tid = String(req.query.table_id || '').slice(0, 60);
    if (!tid) throw badRequest('Thiếu bảng dữ liệu');
    let out = [];
    try { out = await ctx.tablesService.options(tid, String(req.query.q || '').slice(0, 100), req.user); } catch (e) { throw badRequest(`Không tra được bảng dữ liệu: ${e.message}`); }
    res.json((Array.isArray(out) ? out : []).slice(0, 50).map((x) => ({ id: String(x.id), label: String(x.label ?? x.id) })));
  }));

  // ------------------------------------------------------------------ Khóa tệp (trước khi trình ký)
  r.post('/:id/files/:fid/lock', ah(async (req, res) => {
    const x = loadReq(req);
    const f = db.get('SELECT * FROM files WHERE id = ? AND deleted_at IS NULL', toInt(req.params.fid));
    if (!f || f.entity !== 'request' || f.entity_id !== x.id) throw notFound('Tệp không thuộc đề xuất này');
    const involved = x.requester_id === req.user.id || rbac.isAdmin(req.user) || svc.isApproverAny(x.id, req.user.id);
    if (!involved) throw forbidden('Chỉ người đề xuất hoặc người duyệt được khóa tệp');
    const { locked } = validate(req.body, { locked: { type: 'bool' } });
    const want = locked === undefined || locked === null ? 1 : locked;
    if (want) {
      if (x.status === 'draft') throw badRequest('Gửi đề xuất trước khi khóa tệp trình ký');
      db.run('INSERT OR IGNORE INTO req_locked_files (file_id, request_id, locked_by, locked_at) VALUES (?, ?, ?, ?)', f.id, x.id, req.user.id, T());
    } else {
      if (x.requester_id !== req.user.id && !rbac.isAdmin(req.user)) throw forbidden('Chỉ người đề xuất được mở khóa tệp');
      if (has(db, 'esign_docs') && db.get(`SELECT 1 FROM esign_docs WHERE source_type = 'request' AND source_id = ? AND source_file_id = ? AND status = 'pending' AND deleted_at IS NULL`, x.id, f.id)) {
        throw badRequest('Tệp đang được trình ký — không mở khóa được');
      }
      db.run('DELETE FROM req_locked_files WHERE file_id = ?', f.id);
    }
    svc.hist(x.id, req.user.id, want ? 'lock_file' : 'unlock_file', `${want ? 'khóa' : 'mở khóa'} tệp “${f.original_name}”`);
    audit.log(req, want ? 'request.lock_file' : 'request.unlock_file', 'request', x.id, `${want ? 'Khóa' : 'Mở khóa'} tệp ${f.original_name} của đề xuất ${x.code || ''}`);
    res.json({ ok: true, locked: !!want });
  }));

  // ------------------------------------------------------------------ Ký điện tử
  const esignOk = () => !!(ctx.esignService && typeof ctx.esignService.createFromFile === 'function');
  r.post('/:id/esign', ah(async (req, res) => {
    const x = loadReq(req);
    if (!esignOk()) throw badRequest('Chức năng ký điện tử chưa được kích hoạt');
    if (['draft', 'cancelled', 'invalidated'].includes(x.status)) throw badRequest('Chỉ trình ký tệp của đề xuất đã gửi');
    const involved = x.requester_id === req.user.id || svc.isApproverAny(x.id, req.user.id);
    if (!involved) throw forbidden('Chỉ người đề xuất hoặc người duyệt được trình ký tệp của đề xuất');
    const d = validate(req.body, {
      file_id: { type: 'int', required: true, label: 'Tệp trình ký' }, title: { type: 'string', max: 300 }, signers: { type: 'array', required: true, label: 'Người ký' },
      sign_order: { type: 'enum', values: ['sequential', 'parallel'] }, due_date: { type: 'string', max: 20 }, watchers: { type: 'array', of: 'int' }, description: { type: 'string', max: 2000 },
    });
    const f = db.get('SELECT * FROM files WHERE id = ? AND deleted_at IS NULL', d.file_id);
    if (!f || f.entity !== 'request' || f.entity_id !== x.id) throw badRequest('Tệp không thuộc đề xuất này');
    if (!db.get('SELECT 1 FROM req_locked_files WHERE file_id = ?', f.id)) throw badRequest('Chỉ trình ký tệp đã khóa — hãy khóa tệp trước khi trình ký');
    const id = await ctx.esignService.createFromFile(req.user, {
      file_id: f.id, title: d.title || `${x.code || 'Đề xuất'}: ${x.title}`.slice(0, 300), signers: d.signers, sign_order: d.sign_order || 'sequential',
      due_date: d.due_date || null, watchers: d.watchers || [], description: d.description || null, source_type: 'request', source_id: x.id,
    }, req);
    svc.tx(() => svc.hist(x.id, req.user.id, 'esign', `trình ký điện tử tệp “${f.original_name}” (${d.signers.length} người ký)`));
    res.json({ id });
  }));
  /** Ký và chấp thuận: người duyệt đang đến lượt cũng là người ký đang đến lượt của hồ sơ ký thuộc đề xuất. */
  r.post('/:id/sign-approve', ah(async (req, res) => {
    const x = loadReq(req);
    if (!esignOk() || typeof ctx.esignService.sign !== 'function') throw badRequest('Không ký trực tiếp được — mở trang Ký điện tử để ký');
    const d = validate(req.body, { esign_doc_id: { type: 'int', required: true, label: 'Hồ sơ ký' }, password: { type: 'string', required: true, max: 200, trim: false, label: 'Mật khẩu xác thực' },
      note: { type: 'string', max: 1000 }, signature_id: { type: 'int' }, data: { type: 'json' } });
    svc.requireActor(req.user, x); // phải là người duyệt đang đến lượt
    const doc = db.get(`SELECT * FROM esign_docs WHERE id = ? AND source_type = 'request' AND source_id = ? AND deleted_at IS NULL`, d.esign_doc_id, x.id);
    if (!doc) throw notFound('Hồ sơ ký không thuộc đề xuất này');
    const s = db.get(`SELECT * FROM esign_signers WHERE doc_id = ? AND user_id = ?`, doc.id, req.user.id);
    if (!s || s.status !== 'pending' || s.role === 'approve') throw badRequest('Chưa đến lượt bạn ký hồ sơ này');
    // Kiểm tra trước dữ liệu người duyệt (trường bắt buộc) để không ký rồi mới báo lỗi
    const step = svc.currentStep(x);
    const afs = svc.approverFieldsOf(x, step);
    if (afs.length) {
      const keys = new Set(afs.map((f) => f.key));
      F.validateData(parseJson(x.fields, []), d.data || {}, db, { only: (f) => keys.has(f.key), base: parseJson(x.data, {}), tables: ctx.tablesService, checkFiles: svc.fileChecker(req.user, x.id) });
    }
    const signed = await ctx.esignService.sign(req, doc.id, { password: d.password, note: d.note, signature_id: d.signature_id });
    let out;
    try {
      out = svc.tx(() => svc.approve(req.user, svc.get(x.id), d.note ? `${d.note} (đã ký điện tử ${doc.code})` : `Đã ký điện tử ${doc.code}`, d.data || null));
    } catch (e) {
      throw badRequest(`Đã ký hồ sơ ${doc.code} nhưng chưa duyệt được đề xuất: ${e.message}`);
    }
    audit.log(req, 'request.sign_approve', 'request', x.id, `Ký điện tử ${doc.code} và duyệt đề xuất ${x.code}`, { esign_doc_id: doc.id, final: out.final });
    res.json({ ok: true, ...out, esign: signed, status: svc.get(x.id).status });
  }));

  // ------------------------------------------------------------------ Mẫu in Word theo loại đề xuất
  r.get('/types/:tid/print-templates', (req, res) => {
    const t = svc.getType(toInt(req.params.tid));
    if (!t) throw notFound('Không tìm thấy loại đề xuất');
    const rows = db.all(`SELECT p.*, f.original_name, f.size FROM req_print_templates p LEFT JOIN files f ON f.id = p.file_id
                         WHERE p.type_id = ? AND p.deleted_at IS NULL ORDER BY p.sort_order, p.id`, t.id);
    res.json({ templates: canManage(req.user) ? rows : rows.filter((x) => x.is_active), vars: printVars(t), print_approved_only: !!t.print_approved_only });
  });
  r.get('/types/:tid/print-templates/sample', (req, res) => {
    const t = svc.getType(toInt(req.params.tid));
    if (!t) throw notFound('Không tìm thấy loại đề xuất');
    const fields = t.fields.filter((f) => f.type !== 'title');
    const rows = [['Số phiếu', '{{so_phieu}}'], ['Mã đề xuất', '{{ma}}'], ['Tiêu đề', '{{tieu_de}}'], ['Người đề xuất', '{{nguoi_tao}}, {{chuc_danh_nguoi_tao}}, {{phong}}'],
      ['Ngày gửi', '{{ngay_gui}}'],
      ...fields.filter((f) => f.type !== 'table').flatMap((f) => [[f.label, `{{${f.key}}}`], ...((f.type === 'money' || (f.type === 'formula' && f.format === 'money')) ? [[`${f.label} (bằng chữ)`, `{{${f.key}_bang_chu}}`]] : [])]),
      ['Trạng thái', '{{trang_thai}} {{ngay_ket_thuc}}'], ['Mã QR tra cứu', '{{ma_qr}}']];
    const loops = [
      ...fields.filter((f) => f.type === 'table').map((f) => ({ title: f.label, name: f.key, columns: (f.columns || []).map((c) => ({ label: c.label, key: c.key })),
        totals: (f.columns || []).filter((c) => ['number', 'money'].includes(c.type)).map((c) => ({ key: c.key, var: `{{${f.key}_tong_${c.key}}}` })) })),
      { title: 'Ý kiến xử lý, phê duyệt', name: 'luong_duyet', columns: [{ label: 'Bước', key: 'ten_buoc' }, { label: 'Người duyệt', key: 'nguoi_duyet' }, { label: 'Kết quả', key: 'ket_qua' }, { label: 'Ý kiến', key: 'y_kien' }, { label: 'Thời gian', key: 'thoi_gian' }] },
    ];
    const buf = PK.sampleDocx({
      orgParent: ctx.settings.get('org.parent', 'Ủy ban nhân dân phường Bình Quới'), orgName: ctx.settings.get('org.name', 'Ban Quản lý dự án đầu tư xây dựng phường Bình Quới'),
      title: 'PHIẾU ĐỀ XUẤT', subtitle: t.name, rows, loops,
      notes: ['Mẫu gợi ý do hệ thống tạo. Có thể sửa định dạng, thêm bớt biến (tên biến đặt trong cặp ngoặc nhọn kép) theo danh sách biến; dòng bảng có biến bắt đầu bằng dấu # được lặp cho từng dòng dữ liệu.'],
    });
    PK.sendDocx(res, `mau-in-${unaccent(t.name).replace(/[^a-z0-9]+/g, '-')}.docx`, buf);
  });
  function readTplFile(user, fileId) {
    const f = db.get('SELECT * FROM files WHERE id = ? AND deleted_at IS NULL', fileId);
    if (!f) throw badRequest('Không tìm thấy tệp mẫu');
    if (f.entity && f.entity !== 'request_print_tpl') throw badRequest('Tệp mẫu không hợp lệ');
    if (!f.entity && f.uploaded_by !== user.id) throw forbidden('Tệp mẫu không do bạn tải lên');
    if (!/\.docx$/i.test(f.original_name)) throw badRequest('Mẫu in phải là tệp Word .docx');
    const fs = require('fs');
    let buf;
    try { buf = fs.readFileSync(files.absPath(f)); } catch (_) { throw badRequest('Tệp mẫu đã bị mất trên máy chủ'); }
    let vars;
    try { vars = PK.checkTemplate(buf); } catch (e) { throw badRequest(e.message); }
    return { f, vars };
  }
  r.post('/types/:tid/print-templates', ah(async (req, res) => {
    if (!canManage(req.user)) throw forbidden('Chỉ người quản lý loại đề xuất được thêm mẫu in');
    const t = svc.getType(toInt(req.params.tid));
    if (!t) throw notFound('Không tìm thấy loại đề xuất');
    const d = validate(req.body, { name: { type: 'string', required: true, max: 200, label: 'Tên mẫu in' }, description: { type: 'string', max: 1000 },
      file_id: { type: 'int', required: true, label: 'Tệp mẫu .docx' } });
    const { f, vars } = readTplFile(req.user, d.file_id);
    const known = new Set(printVars(t).map((v) => v.var));
    const inner = new Set(['stt', 'buoc', 'ten_buoc', 'nguoi_duyet', 'chuc_danh', 'ket_qua', 'y_kien', 'thoi_gian', ...t.fields.flatMap((x) => (x.columns || []).map((c) => c.key))]);
    const unknown = vars.filter((v) => !known.has(v) && !inner.has(v));
    const id = db.tx(() => {
      const pid = db.insert('req_print_templates', { type_id: t.id, name: d.name, description: d.description || null, file_id: f.id, is_active: 1,
        sort_order: db.value('SELECT COALESCE(MAX(sort_order), 0) + 1 FROM req_print_templates WHERE type_id = ?', t.id), created_by: req.user.id, created_at: T(), updated_at: T() });
      db.run(`UPDATE files SET entity = 'request_print_tpl', entity_id = ? WHERE id = ?`, pid, f.id);
      return pid;
    });
    audit.log(req, 'request_type.print_template', 'request_type', t.id, `Thêm mẫu in “${d.name}” cho loại đề xuất ${t.name}`);
    res.json({ id, vars, unknown });
  }));
  r.put('/print-templates/:pid', ah(async (req, res) => {
    if (!canManage(req.user)) throw forbidden('Chỉ người quản lý loại đề xuất được sửa mẫu in');
    const p = db.get('SELECT * FROM req_print_templates WHERE id = ? AND deleted_at IS NULL', toInt(req.params.pid));
    if (!p) throw notFound('Không tìm thấy mẫu in');
    const d = validate(req.body, { name: { type: 'string', max: 200 }, description: { type: 'string', max: 1000 }, is_active: { type: 'bool' }, file_id: { type: 'int' }, sort_order: { type: 'int' } }, { partial: true });
    const upd = { updated_at: T() };
    for (const k of ['name', 'description', 'is_active', 'sort_order']) if (d[k] !== undefined && d[k] !== null) upd[k] = d[k];
    let vars = null;
    db.tx(() => {
      if (d.file_id && d.file_id !== p.file_id) {
        const x = readTplFile(req.user, d.file_id); vars = x.vars;
        upd.file_id = x.f.id;
        db.run(`UPDATE files SET entity = 'request_print_tpl', entity_id = ? WHERE id = ?`, p.id, x.f.id);
        db.run('UPDATE files SET deleted_at = ? WHERE id = ?', T(), p.file_id);
      }
      db.update('req_print_templates', p.id, upd);
    });
    audit.log(req, 'request_type.print_template_update', 'request_type', p.type_id, `Sửa mẫu in “${d.name || p.name}”`);
    res.json({ ok: true, vars });
  }));
  r.delete('/print-templates/:pid', ah(async (req, res) => {
    if (!canManage(req.user)) throw forbidden('Chỉ người quản lý loại đề xuất được xóa mẫu in');
    const p = db.get('SELECT * FROM req_print_templates WHERE id = ? AND deleted_at IS NULL', toInt(req.params.pid));
    if (!p) throw notFound('Không tìm thấy mẫu in');
    db.update('req_print_templates', p.id, { deleted_at: T() });
    audit.log(req, 'request_type.print_template_delete', 'request_type', p.type_id, `Xóa mẫu in “${p.name}”`);
    res.json({ ok: true });
  }));
  r.get('/:id/print/:pid', ah(async (req, res) => {
    const x = loadReq(req);
    if (x.status === 'draft') throw badRequest('Đề xuất chưa gửi — chưa in được');
    const t = svc.getType(x.type_id);
    if (t && t.print_approved_only && x.status !== 'approved') throw forbidden('Loại đề xuất này chỉ cho in sau khi đề xuất được phê duyệt');
    const p = db.get('SELECT * FROM req_print_templates WHERE id = ? AND type_id = ? AND deleted_at IS NULL', toInt(req.params.pid), x.type_id);
    if (!p) throw notFound('Không tìm thấy mẫu in của loại đề xuất này');
    const f = db.get('SELECT * FROM files WHERE id = ? AND deleted_at IS NULL', p.file_id);
    if (!f) throw notFound('Tệp mẫu in đã bị xóa');
    const buf = require('fs').readFileSync(files.absPath(f));
    const pd = buildPrintData(ctx, svc, x, t, req.user, `${req.protocol}://${req.get('host')}`);
    let out;
    try { out = await PK.renderWithQr(buf, pd.data, { qrText: pd.qrText, lookupText: pd.lookup }); } catch (e) { throw badRequest(`Không điền được mẫu in: ${e.message}`); }
    audit.log(req, 'request.print_docx', 'request', x.id, `In đề xuất ${x.code} theo mẫu “${p.name}”`);
    PK.sendDocx(res, `${(x.code || `de-xuat-${x.id}`).replace(/[^\wĐđ-]+/g, '-')}-${unaccent(p.name).replace(/[^a-z0-9]+/g, '-')}.docx`, out.buffer);
  }));
}

module.exports = { routes, decorateDetail, addLink, linksOf, linksForTarget, printVars, buildPrintData, LINK_TYPES, esignDocsOf };
