'use strict';
/**
 * Quy trình – chức năng mở rộng đợt 3:
 *  - Việc cần làm theo bước; chuyển bước / kéo ngược hàng loạt (tối đa 20 phiếu); tra phiếu theo mã trên mọi quy trình
 *  - Xuất lịch sử thời gian từng bước ra Excel; báo cáo phễu chuyển đổi, thời gian trung bình theo bước và người, lý do thất bại
 *  - Mẫu in Word (.docx) theo quy trình (bảng lặp dòng, mã QR, tùy chọn in kèm thảo luận)
 *  - Trình ký điện tử ở bước được phép (tệp đã khóa), "Ký và chuyển bước"
 *  - Liên kết phiếu với đề xuất (dùng ctx.requestsService)
 *  - Trường bảng: đọc từ Excel / CSV; "Từ bảng dữ liệu"
 */
const fs = require('fs');
const { ah, validate, badRequest, forbidden, notFound, toInt, now, today, unaccent } = require('../../core/http');
const F = require('./fields');
const K = require('../requests/fieldkit');
const PK = require('../requests/printkit');
const { buildXlsx } = require('../../lib/xlsx');
const { PERM, JOB_STATUS, VISIT_RESULT, parseJson } = require('./service');

const has = (db, table) => !!db.get(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?`, table);
const fmtDT = (s) => (s ? `${String(s).slice(11, 16)} ${String(s).slice(8, 10)}/${String(s).slice(5, 7)}/${String(s).slice(0, 4)}` : '');
const fmtD = (s) => (s ? `${String(s).slice(8, 10)}/${String(s).slice(5, 7)}/${String(s).slice(0, 4)}` : '');
const hoursBetween = (a, b) => {
  const h = (new Date(String(b).replace(' ', 'T')) - new Date(String(a).replace(' ', 'T'))) / 3600000;
  return Number.isFinite(h) && h >= 0 ? Math.round(h * 10) / 10 : null;
};

function tablesList(ctx) {
  if (!ctx.tablesService || typeof ctx.tablesService.list !== 'function') return [];
  try {
    const l = ctx.tablesService.list();
    return Array.isArray(l) ? l.map((t) => ({ id: String(t.id), name: t.name || t.title || `Bảng ${t.id}` })) : [];
  } catch (e) { return []; }
}
/** Thông tin chung đã khóa: quy trình bật "khóa sau bước 1" và phiếu đã được chuyển bước ít nhất một lần. */
function generalLocked(db, tpl, job) {
  if (!tpl || !tpl.options || !tpl.options.lock_general) return false;
  return !!db.get(`SELECT 1 FROM wf_visits WHERE job_id = ? AND result IN ('forward','auto') LIMIT 1`, job.id);
}
function esignDocsOf(ctx, user, jid) {
  const { db } = ctx;
  if (!has(db, 'esign_docs')) return [];
  const S = { pending: 'Chờ ký', completed: 'Hoàn thành', rejected: 'Đã từ chối', voided: 'Đã vô hiệu' };
  const SS = { waiting: 'Chưa đến lượt', pending: 'Đến lượt', signed: 'Đã ký', approved: 'Đã xác nhận', rejected: 'Từ chối', skipped: 'Không thực hiện' };
  return db.all(`SELECT id, code, title, status, source_file_id, created_by, created_at, completed_at FROM esign_docs
                 WHERE source_type = 'workflow_job' AND source_id = ? AND deleted_at IS NULL ORDER BY id`, jid).map((d) => {
    const signers = db.all(`SELECT s.user_id, s.role, s.status, s.acted_at, u.full_name FROM esign_signers s LEFT JOIN users u ON u.id = s.user_id WHERE s.doc_id = ? ORDER BY s.step, s.id`, d.id);
    const mine = signers.find((s) => s.user_id === user.id);
    return {
      ...d, status_label: S[d.status] || d.status, link: `/esign/${d.id}`,
      signers: signers.map((s) => ({ user_id: s.user_id, name: s.full_name, role: s.role, status: s.status, status_label: SS[s.status] || s.status, acted_at: s.acted_at })),
      my_turn: !!(mine && mine.status === 'pending' && d.status === 'pending' && mine.role !== 'approve'),
    };
  });
}

function decorateJob(ctx, svc, me, j, t, out, { manage, handler }) {
  const { db, rbac } = ctx;
  const active = j.status === 'active';
  const opt = t.options || {};
  out.general_locked = generalLocked(db, t, j) && !manage;
  out.perm.edit = out.perm.edit && !out.general_locked;
  out.perm.edit_prev = active && ((opt.prev_edit === 'open' && (handler || manage)) || (opt.prev_edit === 'manager' && manage));
  out.perm.checklist = active && (handler || manage);
  out.perm.back_all = active && svc.prevStepsOf(j).length > 0;
  const cur = out.current_step;
  // Liên kết với đề xuất
  out.request_links = ctx.requestsService && ctx.requestsService.linksForTarget ? ctx.requestsService.linksForTarget(me, 'workflow_job', j.id) : [];
  out.perm.link_request = !!ctx.requestsService && (j.created_by === me.id || handler || manage);
  // Ký điện tử
  out.locked_files = db.all('SELECT file_id, locked_by, locked_at FROM wf_locked_files WHERE job_id = ?', j.id);
  out.esign_docs = esignDocsOf(ctx, me, j.id);
  const esignOk = !!(ctx.esignService && typeof ctx.esignService.createFromFile === 'function') && rbac.can(me, 'esign.use');
  out.step_esign = !!(cur && cur.config && cur.config.esign);
  out.perm.esign = esignOk && active && out.step_esign && (handler || manage || j.created_by === me.id);
  out.perm.lock_files = active && (handler || manage || j.created_by === me.id);
  // Mẫu in Word
  out.print_templates = db.all('SELECT id, name, description, include_comments FROM wf_print_templates WHERE template_id = ? AND deleted_at IS NULL AND is_active = 1 ORDER BY sort_order, id', t.id);
  // Trường bảo mật bị ẩn với người xem (giao diện hiển thị “Bảo mật”)
  out.fields = (out.fields || []).map((f) => (f.secure ? { ...f, secure: { restricted: true, users: f.secure.users, steps: f.secure.steps } } : f));
}

// =====================================================================================================================
// Mẫu in
// =====================================================================================================================
function printVars(tpl) {
  const vars = [
    ['ma_phieu', 'Mã phiếu'], ['so_phieu', 'Số phiếu (bộ đếm)'], ['ma_tra_cuu', 'Mã tra cứu'], ['tieu_de', 'Tiêu đề phiếu'], ['quy_trinh', 'Tên quy trình'],
    ['phong_phu_trach', 'Phòng phụ trách quy trình'], ['trang_thai', 'Trạng thái'], ['buoc_hien_tai', 'Bước hiện tại / bước kết thúc'],
    ['nguoi_xu_ly', 'Người đang xử lý / xử lý cuối'], ['han_buoc', 'Hạn bước'], ['nguoi_tao', 'Người tạo phiếu'], ['ngay_tao', 'Ngày tạo'],
    ['ngay_hoan_thanh', 'Ngày hoàn thành'], ['ly_do_that_bai', 'Lý do thất bại'], ['mo_ta', 'Mô tả, ghi chú'], ['nhan', 'Nhãn'],
    ['lien_ket', 'Đường dẫn tới phiếu'], ['ma_qr', 'Ảnh mã QR dẫn tới phiếu (đặt trong một ô riêng)'], ['ngay_in', 'Ngày giờ in'],
    ['ngay', 'Ngày'], ['thang', 'Tháng'], ['nam', 'Năm'], ['co_quan', 'Tên cơ quan'], ['co_quan_cap_tren', 'Cơ quan cấp trên'],
    ['#cac_buoc', 'Lặp dòng các bước đã xử lý: {{buoc}} {{nguoi_xu_ly}} {{nhan_luc}} {{ket_thuc}} {{thoi_luong}} {{ket_qua}} {{ghi_chu}}'],
    ['#thao_luan', 'Lặp dòng thảo luận (khi mẫu bật “in kèm thảo luận”): {{nguoi_viet}} {{thoi_gian}} {{noi_dung}}'],
  ].map(([v, l]) => ({ var: v, label: l, group: 'Chung' }));
  for (const f of tpl.fields || []) {
    if (f.type === 'title') continue;
    const g = f.stage_key ? 'Trường theo bước' : 'Trường chung';
    if (f.type === 'table') {
      vars.push({ var: `#${f.key}`, label: `${f.label} (lặp dòng: ${(f.columns || []).map((c) => `{{${c.key}}}`).join(' ')})`, group: g });
      for (const c of f.columns || []) if (['number', 'money'].includes(c.type)) vars.push({ var: `${f.key}_tong_${c.key}`, label: `${f.label}: tổng cột ${c.label}`, group: g });
      continue;
    }
    vars.push({ var: f.key, label: `${f.label}${f.secure ? ' (bảo mật: chỉ in khi người in được xem)' : ''}`, group: g });
    if (['money', 'currency'].includes(f.type) || (f.type === 'formula' && f.format === 'money')) vars.push({ var: `${f.key}_bang_chu`, label: `${f.label} (bằng chữ)`, group: g });
  }
  return vars;
}
const cellText = (c, v) => {
  if (v === null || v === undefined || v === '') return '';
  if (c.type === 'money') return Number(v).toLocaleString('vi-VN');
  if (c.type === 'number') return Number(v).toLocaleString('vi-VN', { maximumFractionDigits: 4 });
  if (c.type === 'date') return fmtD(v);
  return String(v);
};
function buildPrintData(ctx, svc, user, j, t, { includeComments = false, baseUrl = '' } = {}) {
  const { db, settings } = ctx;
  const data = svc.visibleData(user, j, t).data;
  const visits = db.all(`SELECT v.*, u.full_name AS assignee_name, e.full_name AS ended_name FROM wf_visits v LEFT JOIN users u ON u.id = v.assignee_id
                         LEFT JOIN users e ON e.id = v.ended_by WHERE v.job_id = ? ORDER BY v.id`, j.id);
  const cur = svc.getStep(j.current_step_id);
  const t0 = now();
  const link = (ctx.mail && ctx.mail.linkFor && ctx.mail.linkFor(`/workflow/jobs/${j.id}`)) || `${baseUrl}/#/workflow/jobs/${j.id}`;
  const out = {
    ma_phieu: j.code, so_phieu: j.counter_no || '', ma_tra_cuu: `${j.code}${j.counter_no ? ` (số ${j.counter_no})` : ''}`, tieu_de: j.title, quy_trinh: t.name,
    phong_phu_trach: t.department_id ? db.value('SELECT name FROM departments WHERE id = ?', t.department_id) || '' : '',
    trang_thai: JOB_STATUS[j.status] || j.status, buoc_hien_tai: cur ? cur.name : '', nguoi_xu_ly: svc.nameOf(j.assignee_id), han_buoc: j.status === 'active' ? fmtD(j.step_due_at) : '',
    nguoi_tao: svc.nameOf(j.created_by), ngay_tao: fmtD(j.created_at), ngay_hoan_thanh: fmtDT(j.completed_at), ly_do_that_bai: j.fail_reason ? `${j.fail_reason}${j.fail_note ? `: ${j.fail_note}` : ''}` : '',
    mo_ta: j.description || '', nhan: svc.jobTags(j.id).join(', '), lien_ket: link, ngay_in: fmtDT(t0), ngay: t0.slice(8, 10), thang: t0.slice(5, 7), nam: t0.slice(0, 4),
    co_quan: settings.get('org.name', 'Ban Quản lý dự án đầu tư xây dựng phường Bình Quới'), co_quan_cap_tren: settings.get('org.parent', 'Ủy ban nhân dân phường Bình Quới'),
    cac_buoc: visits.map((v) => ({
      buoc: v.step_name, nguoi_xu_ly: v.ended_by && v.ended_by !== v.assignee_id ? `${v.assignee_name} (thực hiện: ${v.ended_name})` : v.assignee_name,
      nhan_luc: fmtDT(v.started_at), ket_thuc: v.ended_at ? fmtDT(v.ended_at) : 'Đang xử lý', thoi_luong: (() => { const h = hoursBetween(v.started_at, v.ended_at || t0); return h === null ? '' : `${h.toLocaleString('vi-VN')} giờ`; })(),
      ket_qua: v.result ? VISIT_RESULT[v.result] || v.result : '', ghi_chu: v.note || '',
    })),
    thao_luan: includeComments ? db.all(`SELECT c.body, c.created_at, u.full_name FROM comments c JOIN users u ON u.id = c.user_id
                                         WHERE c.entity = 'workflow_job' AND c.entity_id = ? AND c.deleted_at IS NULL ORDER BY c.id`, j.id)
      .map((c) => ({ nguoi_viet: c.full_name, thoi_gian: fmtDT(c.created_at), noi_dung: c.body })) : [],
  };
  for (const f of t.fields) {
    if (f.type === 'title') continue;
    const v = data[f.key];
    if (f.type === 'table') {
      const rows = Array.isArray(v) ? v : [];
      out[f.key] = rows.map((row) => Object.fromEntries((f.columns || []).map((c) => [c.key, cellText(c, row[c.key])])));
      const tot = K.tableTotals(f, rows);
      for (const c of f.columns || []) if (tot[c.key] !== undefined) out[`${f.key}_tong_${c.key}`] = cellText(c, tot[c.key]);
      continue;
    }
    out[f.key] = F.formatValue(f, v, svc.nameOf, svc.fileName);
    if (['money', 'currency'].includes(f.type) || (f.type === 'formula' && f.format === 'money')) out[`${f.key}_bang_chu`] = v === null || v === undefined || v === '' ? '' : K.moneyWords(v);
  }
  return { data: out, qrText: link.startsWith('http') ? link : out.ma_tra_cuu, lookup: out.ma_tra_cuu };
}

// =====================================================================================================================
// Routes
// =====================================================================================================================
function routes(r, ctx, svc, { loadJob, loadTpl, listQuery, stepTitle }) {
  const { db, rbac, audit, files } = ctx;
  const T = () => now();
  const isNum = (req, res, next, v) => (/^\d+$/.test(v) ? next() : next('route'));
  r.param('cid', isNum); r.param('pid', isNum); r.param('fid', isNum); r.param('lid', isNum);
  const canManageTpls = (u) => rbac.can(u, PERM.templates);

  // ------------------------------------------------------------------ Việc cần làm của bước
  r.put('/jobs/:id/checklist/:cid', ah(async (req, res) => {
    const j = loadJob(req);
    if (j.status !== 'active' || !(svc.isHandler(req.user, j) || svc.canManage(req.user, j))) throw forbidden('Chỉ người đang xử lý hoặc quản lý quy trình được cập nhật việc cần làm');
    const c = db.get('SELECT * FROM wf_checklist WHERE id = ? AND job_id = ? AND visit_id = ?', toInt(req.params.cid), j.id, j.current_visit_id);
    if (!c) throw notFound('Không tìm thấy việc cần làm của bước hiện tại');
    const { done } = validate(req.body, { done: { type: 'bool', required: true, label: 'Trạng thái' } });
    svc.tx(() => {
      db.update('wf_checklist', c.id, { done: done ? 1 : 0, done_by: done ? req.user.id : null, done_at: done ? T() : null });
      svc.hist(j.id, req.user.id, 'checklist', `${done ? 'hoàn thành' : 'bỏ đánh dấu'} việc cần làm “${c.content}”`, svc.onBehalfOf(req.user, j));
    });
    res.json({ ok: true });
  }));
  r.post('/jobs/:id/checklist', ah(async (req, res) => {
    const j = loadJob(req);
    if (j.status !== 'active' || !(svc.isHandler(req.user, j) || svc.canManage(req.user, j))) throw forbidden('Chỉ người đang xử lý hoặc quản lý quy trình được thêm việc cần làm');
    const { content } = validate(req.body, { content: { type: 'string', required: true, max: 300, label: 'Nội dung việc cần làm' } });
    if (db.value('SELECT COUNT(*) FROM wf_checklist WHERE visit_id = ?', j.current_visit_id) >= 50) throw badRequest('Mỗi bước tối đa 50 việc cần làm');
    const id = svc.tx(() => {
      const cid = db.insert('wf_checklist', { job_id: j.id, step_id: j.current_step_id, visit_id: j.current_visit_id, content, sort_order: 999, done: 0, created_by: req.user.id, created_at: T() });
      svc.hist(j.id, req.user.id, 'checklist', `thêm việc cần làm “${content}”`);
      return cid;
    });
    res.json({ id });
  }));

  // ------------------------------------------------------------------ Tra phiếu theo mã trên mọi quy trình
  r.get('/jobs/lookup', (req, res) => {
    const code = String(req.query.code || '').trim().slice(0, 60);
    if (!code) return res.json([]);
    const vis = svc.visibleWhere(req.user);
    const rows = db.all(`SELECT j.id, j.code, j.counter_no, j.title, j.status, j.archived_at, t.name AS template_name FROM wf_jobs j JOIN wf_templates t ON t.id = j.template_id
                         WHERE j.deleted_at IS NULL AND ${vis.where} AND (upper(j.code) = upper(?) OR j.counter_no = ? OR j.code LIKE ? OR j.counter_no LIKE ?)
                         ORDER BY CASE WHEN upper(j.code) = upper(?) OR j.counter_no = ? THEN 0 ELSE 1 END, j.id DESC LIMIT 20`,
    ...vis.params, code, code, `%${code}%`, `${code}%`, code, code);
    res.json(rows.map((x) => ({ ...x, status_label: JOB_STATUS[x.status], exact: x.code.toUpperCase() === code.toUpperCase() || x.counter_no === code })));
  });

  // ------------------------------------------------------------------ Chuyển bước / kéo ngược hàng loạt (tối đa 20 phiếu)
  r.post('/jobs/bulk', ah(async (req, res) => {
    const d = validate(req.body, {
      ids: { type: 'array', of: 'int', required: true, label: 'Danh sách phiếu' }, action: { type: 'enum', values: ['forward', 'back'], required: true, label: 'Thao tác' },
      note: { type: 'string', max: 4000 }, assignee_id: { type: 'int' },
    });
    const ids = [...new Set(d.ids)];
    if (!ids.length) throw badRequest('Chưa chọn phiếu nào');
    if (ids.length > 20) throw badRequest('Mỗi lần xử lý hàng loạt tối đa 20 phiếu');
    if (d.action === 'back' && !d.note) throw badRequest('Kéo ngược hàng loạt cần ghi lý do');
    const results = [];
    for (const id of ids) {
      const j = svc.get(id);
      try {
        if (!j) throw notFound('Không tìm thấy phiếu');
        if (!svc.canView(req.user, j)) throw forbidden('Bạn không có quyền xem phiếu này');
        if (j.status !== 'active') throw badRequest('Phiếu đã kết thúc');
        const after = svc.tx(() => (d.action === 'forward'
          ? svc.forward(req.user, j, { assignee_id: d.assignee_id || null, note: d.note || null })
          : svc.back(req.user, j, { note: d.note })));
        audit.log(req, `workflow_job.bulk_${d.action}`, 'workflow_job', j.id, `${d.action === 'forward' ? 'Chuyển bước' : 'Kéo ngược'} hàng loạt phiếu ${j.code}`);
        results.push({ id, ok: true, code: j.code, title: j.title, step_name: (svc.getStep(after.current_step_id) || {}).name || '', assignee_name: svc.nameOf(after.assignee_id) });
      } catch (e) {
        if (!e.status || e.status >= 500) console.error('[workflow] bulk', id, e);
        results.push({ id, ok: false, code: j ? j.code : null, title: j ? j.title : null, error: e.status && e.status < 500 ? e.message : 'Lỗi hệ thống' });
      }
    }
    const ok = results.filter((x) => x.ok).length;
    res.json({ total: results.length, ok, failed: results.length - ok, results });
  }));

  // ------------------------------------------------------------------ Liên kết đề xuất
  r.post('/jobs/:id/link-request', ah(async (req, res) => {
    const j = loadJob(req);
    if (!ctx.requestsService || !ctx.requestsService.addLink) throw badRequest('Module Đề xuất chưa được kích hoạt');
    if (!(j.created_by === req.user.id || svc.isHandler(req.user, j) || svc.canManage(req.user, j))) throw forbidden('Chỉ người tạo, người xử lý hoặc quản lý quy trình được liên kết');
    const d = validate(req.body, { request_id: { type: 'int', required: true, label: 'Đề xuất' }, note: { type: 'string', max: 500 } });
    const id = ctx.requestsService.addLink(req.user, d.request_id, 'workflow_job', j.id, d.note);
    audit.log(req, 'workflow_job.link_request', 'workflow_job', j.id, `Liên kết phiếu ${j.code} với đề xuất #${d.request_id}`);
    res.json({ id });
  }));
  r.delete('/jobs/:id/link-request/:lid', ah(async (req, res) => {
    const j = loadJob(req);
    const l = has(db, 'req_links') ? db.get(`SELECT * FROM req_links WHERE id = ? AND target_type = 'workflow_job' AND target_id = ?`, toInt(req.params.lid), j.id) : null;
    if (!l) throw notFound('Không tìm thấy liên kết');
    if (!(l.created_by === req.user.id || svc.canManage(req.user, j) || j.created_by === req.user.id)) throw forbidden('Chỉ người tạo liên kết, người tạo phiếu hoặc quản lý quy trình được bỏ liên kết');
    svc.tx(() => { db.run('DELETE FROM req_links WHERE id = ?', l.id); svc.hist(j.id, req.user.id, 'unlink', `bỏ liên kết với đề xuất #${l.request_id}`); });
    audit.log(req, 'workflow_job.unlink_request', 'workflow_job', j.id, `Bỏ liên kết phiếu ${j.code} với đề xuất #${l.request_id}`);
    res.json({ ok: true });
  }));

  // ------------------------------------------------------------------ Xuất lịch sử thời gian từng bước (Excel)
  function scopedJobs(req, t) {
    const from = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.from || '')) ? req.query.from : '';
    const to = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.to || '')) ? req.query.to : '';
    const { where, params } = listQuery(req.user, { template_id: String(t.id), from, to, archived: 'all' });
    return { from, to, jobs: db.all(`SELECT j.* FROM wf_jobs j WHERE ${where} ORDER BY j.id`, ...params) };
  }
  r.get('/templates/:tid/visits-export', (req, res) => {
    const t = loadTpl(req);
    const { from, to, jobs } = scopedJobs(req, t);
    const ids = jobs.map((j) => j.id);
    const byJob = new Map(jobs.map((j) => [j.id, j]));
    const visits = ids.length ? db.all(`SELECT v.*, u.full_name AS assignee_name, e.full_name AS ended_name FROM wf_visits v LEFT JOIN users u ON u.id = v.assignee_id
                                        LEFT JOIN users e ON e.id = v.ended_by WHERE v.job_id IN (${ids.map(() => '?').join(',')}) ORDER BY v.job_id, v.id`, ...ids) : [];
    const n = T();
    // Số lần kéo ngược về bước (phiếu bị trả về và vào lại bước): lượt bắt đầu ngay sau một lượt kết thúc "Trả về"
    const backInto = new Map();
    let prev = null;
    for (const v of visits) {
      if (prev && prev.job_id === v.job_id && prev.result === 'back') { const k = `${v.job_id}:${v.step_id}`; backInto.set(k, (backInto.get(k) || 0) + 1); v.pulled_back = true; }
      prev = v;
    }
    const rowsV = visits.map((v) => {
      const j = byJob.get(v.job_id);
      const h = hoursBetween(v.started_at, v.ended_at || n);
      return {
        code: j.code, counter_no: j.counter_no || '', title: j.title, step: stepTitle({ step_no: v.step_no, name: v.step_name }), assignee: v.assignee_name || '',
        started_at: v.started_at, ended_at: v.ended_at || '', hours: h, due_at: v.due_at || '', late: v.due_at && (v.ended_at || n) > v.due_at && v.result !== 'reassign' ? 'Có' : '',
        result: v.result ? VISIT_RESULT[v.result] || v.result : 'Đang xử lý', ended_by: v.ended_by && v.ended_by !== v.assignee_id ? v.ended_name : '',
        pulled_back: v.pulled_back ? 'Có' : '', back_count: backInto.get(`${v.job_id}:${v.step_id}`) || 0,
      };
    });
    const rowsJ = jobs.map((j) => {
      const vs = visits.filter((v) => v.job_id === j.id);
      const end = j.completed_at || j.failed_at || j.cancelled_at || n;
      return {
        code: j.code, counter_no: j.counter_no || '', title: j.title, status: JOB_STATUS[j.status], created_at: j.created_at, ended_at: j.completed_at || j.failed_at || j.cancelled_at || '',
        hours: hoursBetween(j.created_at, end), steps: new Set(vs.map((v) => v.step_id)).size, visits: vs.length, backs: vs.filter((v) => v.result === 'back').length,
        late: vs.filter((v) => v.due_at && (v.ended_at || n) > v.due_at && v.result !== 'reassign').length,
      };
    });
    const buf = buildXlsx([
      { name: 'Lịch sử từng bước', rows: rowsV, columns: [
        { label: 'Mã phiếu', key: 'code', type: 'text' }, { label: 'Số phiếu', key: 'counter_no', type: 'text' }, { label: 'Tiêu đề phiếu', key: 'title', width: 40 },
        { label: 'Bước', key: 'step', width: 30 }, { label: 'Người xử lý', key: 'assignee' }, { label: 'Vào bước', key: 'started_at', type: 'date' },
        { label: 'Ra khỏi bước', key: 'ended_at', type: 'date' }, { label: 'Thời lượng (giờ)', key: 'hours', type: 'number' }, { label: 'Hạn bước', key: 'due_at', type: 'date' },
        { label: 'Trễ hạn', key: 'late' }, { label: 'Kết quả', key: 'result' }, { label: 'Người thực hiện thay', key: 'ended_by' },
        { label: 'Vào bước do bị kéo ngược', key: 'pulled_back' }, { label: 'Số lần bị kéo ngược về bước này', key: 'back_count', type: 'number' },
      ] },
      { name: 'Tổng hợp theo phiếu', rows: rowsJ, columns: [
        { label: 'Mã phiếu', key: 'code', type: 'text' }, { label: 'Số phiếu', key: 'counter_no', type: 'text' }, { label: 'Tiêu đề phiếu', key: 'title', width: 40 },
        { label: 'Trạng thái', key: 'status' }, { label: 'Ngày tạo', key: 'created_at', type: 'date' }, { label: 'Ngày kết thúc', key: 'ended_at', type: 'date' },
        { label: 'Tổng thời gian (giờ)', key: 'hours', type: 'number' }, { label: 'Số bước đã qua', key: 'steps', type: 'number' }, { label: 'Số lượt xử lý', key: 'visits', type: 'number' },
        { label: 'Số lần kéo ngược', key: 'backs', type: 'number' }, { label: 'Số lượt trễ hạn', key: 'late', type: 'number' },
      ] },
    ]);
    audit.log(req, 'workflow_template.visits_export', 'workflow_template', t.id, `Xuất lịch sử thời gian từng bước quy trình “${t.name}” (${jobs.length} phiếu)`);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(`lich-su-buoc-${unaccent(t.code || 'qt')}-${from || 'dau'}-${to || today()}.xlsx`)}`);
    res.send(buf);
  });

  // ------------------------------------------------------------------ Báo cáo: phễu chuyển đổi, thời gian TB theo bước và người, lý do thất bại
  r.get('/templates/:tid/report', (req, res) => {
    const t = loadTpl(req);
    const { from, to, jobs } = scopedJobs(req, t);
    const ids = jobs.map((j) => j.id);
    const visits = ids.length ? db.all(`SELECT * FROM wf_visits WHERE job_id IN (${ids.map(() => '?').join(',')}) ORDER BY job_id, id`, ...ids) : [];
    const steps = db.all('SELECT * FROM wf_steps WHERE template_id = ? ORDER BY deleted_at IS NOT NULL, step_no, id', t.id)
      .filter((s) => !s.deleted_at || visits.some((v) => v.step_id === s.id));
    const total = jobs.length;
    const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : null);
    let prevReached = null;
    const funnel = steps.map((s) => {
      const vs = visits.filter((v) => v.step_id === s.id);
      const reached = new Set(vs.map((v) => v.job_id)).size;
      const row = {
        step_id: s.id, step_no: s.step_no, name: s.name, deleted: !!s.deleted_at, reached, pct_total: pct(reached, total),
        conversion: prevReached === null ? null : pct(reached, prevReached),
        at_step: jobs.filter((j) => j.status === 'active' && j.current_step_id === s.id).length,
        failed_here: jobs.filter((j) => j.status === 'failed' && j.current_step_id === s.id).length,
        done_here: jobs.filter((j) => j.status === 'done' && j.current_step_id === s.id).length,
        backs: vs.filter((v) => v.result === 'back').length,
      };
      if (!s.deleted_at) prevReached = reached;
      return row;
    });
    // Thời gian TB theo bước và người (lượt đã kết thúc, không tính "giao lại")
    const agg = new Map();
    for (const v of visits) {
      if (!v.ended_at || v.result === 'reassign') continue;
      const k = `${v.step_id}:${v.assignee_id}`;
      if (!agg.has(k)) agg.set(k, { step_id: v.step_id, step_name: v.step_name, step_no: v.step_no, user_id: v.assignee_id, n: 0, hours: 0, late: 0 });
      const o = agg.get(k);
      o.n++; o.hours += hoursBetween(v.started_at, v.ended_at) || 0;
      if (v.due_at && v.ended_at > v.due_at) o.late++;
    }
    const byStepUser = [...agg.values()].map((o) => ({ ...o, name: svc.nameOf(o.user_id), avg_hours: o.n ? Math.round((o.hours / o.n) * 10) / 10 : null, hours: undefined }))
      .sort((a, b) => a.step_no - b.step_no || b.n - a.n);
    const failed = jobs.filter((j) => j.status === 'failed');
    const reasons = new Map();
    for (const j of failed) {
      const k = j.fail_reason || 'Không ghi lý do';
      if (!reasons.has(k)) reasons.set(k, { reason: k, count: 0, steps: new Map() });
      const o = reasons.get(k); o.count++;
      const sn = (steps.find((s) => s.id === j.current_step_id) || {}).name || '';
      o.steps.set(sn, (o.steps.get(sn) || 0) + 1);
    }
    const failReasons = [...reasons.values()].map((o) => ({ reason: o.reason, count: o.count, pct: pct(o.count, failed.length), steps: [...o.steps.entries()].map(([name, count]) => ({ name, count })) }))
      .sort((a, b) => b.count - a.count);
    const totals = { total, active: jobs.filter((j) => j.status === 'active').length, done: jobs.filter((j) => j.status === 'done').length, failed: failed.length,
      cancelled: jobs.filter((j) => j.status === 'cancelled').length, done_pct: pct(jobs.filter((j) => j.status === 'done').length, total), fail_pct: pct(failed.length, total) };
    if (req.query.format === 'xlsx') {
      const buf = buildXlsx([
        { name: 'Phễu chuyển đổi', rows: funnel, columns: [{ label: 'Bước', value: (x) => `${stepTitle(x)}${x.deleted ? ' (đã xóa)' : ''}` }, { label: 'Số phiếu đã đến bước', key: 'reached', type: 'number' },
          { label: '% so với tổng số phiếu', key: 'pct_total', type: 'number' }, { label: '% chuyển đổi từ bước trước', key: 'conversion', type: 'number' },
          { label: 'Đang ở bước', key: 'at_step', type: 'number' }, { label: 'Thất bại tại bước', key: 'failed_here', type: 'number' }, { label: 'Hoàn thành tại bước', key: 'done_here', type: 'number' },
          { label: 'Số lần kéo ngược từ bước', key: 'backs', type: 'number' }] },
        { name: 'TG theo bước và người', rows: byStepUser, columns: [{ label: 'Bước', value: (x) => stepTitle({ step_no: x.step_no, name: x.step_name }) }, { label: 'Người xử lý', key: 'name' },
          { label: 'Số lượt', key: 'n', type: 'number' }, { label: 'Thời gian TB (giờ)', key: 'avg_hours', type: 'number' }, { label: 'Lượt trễ hạn', key: 'late', type: 'number' }] },
        { name: 'Lý do thất bại', rows: failReasons, columns: [{ label: 'Lý do', key: 'reason' }, { label: 'Số phiếu', key: 'count', type: 'number' }, { label: 'Tỷ lệ (%)', key: 'pct', type: 'number' },
          { label: 'Theo bước', value: (x) => x.steps.map((s) => `${s.name}: ${s.count}`).join('; ') }] },
      ]);
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(`bao-cao-quy-trinh-${unaccent(t.code || 'qt')}-${today()}.xlsx`)}`);
      return res.send(buf);
    }
    res.json({ template_id: t.id, from, to, totals, funnel, by_step_user: byStepUser, fail_reasons: failReasons });
  });

  // ------------------------------------------------------------------ Tự lưu trữ ngay (quản lý quy trình)
  r.post('/templates/:tid/auto-archive', ah(async (req, res) => {
    const t = loadTpl(req);
    if (!svc.canManageTpl(req.user, t)) throw forbidden('Chỉ quản lý quy trình được chạy tự lưu trữ');
    if (!(t.options || {}).auto_archive_days) throw badRequest('Quy trình chưa cấu hình số ngày tự lưu trữ');
    const n = svc.tx(() => svc.autoArchive(req.user.id, t.id));
    audit.log(req, 'workflow_job.auto_archive', 'workflow_template', t.id, `Tự lưu trữ ${n} phiếu đã kết thúc quá ${t.options.auto_archive_days} ngày của quy trình “${t.name}”`);
    res.json({ ok: true, count: n });
  }));

  // ------------------------------------------------------------------ Trường bảng; "Từ bảng dữ liệu"
  r.post('/table-parse', ah(async (req, res) => {
    const d = validate(req.body, { name: { type: 'string', max: 255 }, data: { type: 'string', required: true, max: 4500000, label: 'Nội dung tệp' }, columns: { type: 'json', required: true } });
    if (!/\.(xlsx|csv|txt)$/i.test(d.name || '')) throw badRequest('Chỉ nhận tệp Excel (.xlsx) hoặc CSV');
    const cols = K.normColumns(d.columns, 'Bảng');
    const p = K.parseTableFile(Buffer.from(d.data, 'base64'), d.name, cols);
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

  // ------------------------------------------------------------------ Khóa tệp, ký điện tử
  r.post('/jobs/:id/files/:fid/lock', ah(async (req, res) => {
    const j = loadJob(req);
    const f = db.get('SELECT * FROM files WHERE id = ? AND deleted_at IS NULL', toInt(req.params.fid));
    if (!f || f.entity !== 'workflow_job' || f.entity_id !== j.id) throw notFound('Tệp không thuộc phiếu này');
    const allowed = j.created_by === req.user.id || svc.isHandler(req.user, j) || svc.canManage(req.user, j);
    if (!allowed) throw forbidden('Chỉ người tạo, người xử lý hoặc quản lý quy trình được khóa tệp');
    const { locked } = validate(req.body, { locked: { type: 'bool' } });
    const want = locked === undefined || locked === null ? 1 : locked;
    if (want) db.run('INSERT OR IGNORE INTO wf_locked_files (file_id, job_id, locked_by, locked_at) VALUES (?, ?, ?, ?)', f.id, j.id, req.user.id, T());
    else {
      if (!(svc.canManage(req.user, j) || j.created_by === req.user.id)) throw forbidden('Chỉ người tạo phiếu hoặc quản lý quy trình được mở khóa tệp');
      if (has(db, 'esign_docs') && db.get(`SELECT 1 FROM esign_docs WHERE source_type = 'workflow_job' AND source_id = ? AND source_file_id = ? AND status = 'pending' AND deleted_at IS NULL`, j.id, f.id)) {
        throw badRequest('Tệp đang được trình ký — không mở khóa được');
      }
      db.run('DELETE FROM wf_locked_files WHERE file_id = ?', f.id);
    }
    svc.hist(j.id, req.user.id, want ? 'lock_file' : 'unlock_file', `${want ? 'khóa' : 'mở khóa'} tệp “${f.original_name}”`);
    audit.log(req, want ? 'workflow_job.lock_file' : 'workflow_job.unlock_file', 'workflow_job', j.id, `${want ? 'Khóa' : 'Mở khóa'} tệp ${f.original_name} của phiếu ${j.code}`);
    res.json({ ok: true, locked: !!want });
  }));
  const esignOk = () => !!(ctx.esignService && typeof ctx.esignService.createFromFile === 'function');
  r.post('/jobs/:id/esign', ah(async (req, res) => {
    const j = loadJob(req);
    if (!esignOk()) throw badRequest('Chức năng ký điện tử chưa được kích hoạt');
    if (j.status !== 'active') throw badRequest('Phiếu đã kết thúc');
    const cur = svc.getStep(j.current_step_id);
    if (!cur || !cur.config || !cur.config.esign) throw forbidden('Bước hiện tại không được phép trình ký điện tử');
    if (!(j.created_by === req.user.id || svc.isHandler(req.user, j) || svc.canManage(req.user, j))) throw forbidden('Chỉ người tạo, người xử lý hoặc quản lý quy trình được trình ký');
    const d = validate(req.body, {
      file_id: { type: 'int', required: true, label: 'Tệp trình ký' }, title: { type: 'string', max: 300 }, signers: { type: 'array', required: true, label: 'Người ký' },
      sign_order: { type: 'enum', values: ['sequential', 'parallel'] }, due_date: { type: 'string', max: 20 }, watchers: { type: 'array', of: 'int' }, description: { type: 'string', max: 2000 },
    });
    const f = db.get('SELECT * FROM files WHERE id = ? AND deleted_at IS NULL', d.file_id);
    if (!f || f.entity !== 'workflow_job' || f.entity_id !== j.id) throw badRequest('Tệp không thuộc phiếu này');
    if (!db.get('SELECT 1 FROM wf_locked_files WHERE file_id = ?', f.id)) throw badRequest('Chỉ trình ký tệp đã khóa — hãy khóa tệp trước khi trình ký');
    const id = await ctx.esignService.createFromFile(req.user, {
      file_id: f.id, title: d.title || `${j.code}: ${j.title}`.slice(0, 300), signers: d.signers, sign_order: d.sign_order || 'sequential',
      due_date: d.due_date || null, watchers: d.watchers || [], description: d.description || null, source_type: 'workflow_job', source_id: j.id,
    }, req);
    svc.tx(() => svc.hist(j.id, req.user.id, 'esign', `trình ký điện tử tệp “${f.original_name}” tại bước “${cur.name}” (${d.signers.length} người ký)`));
    res.json({ id });
  }));
  /** Ký (và chuyển bước): người đang xử lý là người ký đang đến lượt của hồ sơ ký thuộc phiếu. */
  r.post('/jobs/:id/sign-forward', ah(async (req, res) => {
    const j = loadJob(req);
    if (!esignOk() || typeof ctx.esignService.sign !== 'function') throw badRequest('Không ký trực tiếp được — mở trang Ký điện tử để ký');
    const d = validate(req.body, { esign_doc_id: { type: 'int', required: true, label: 'Hồ sơ ký' }, password: { type: 'string', required: true, max: 200, trim: false, label: 'Mật khẩu xác thực' },
      note: { type: 'string', max: 1000 }, signature_id: { type: 'int' }, forward: { type: 'bool' }, assignee_id: { type: 'int' } });
    const doc = db.get(`SELECT * FROM esign_docs WHERE id = ? AND source_type = 'workflow_job' AND source_id = ? AND deleted_at IS NULL`, d.esign_doc_id, j.id);
    if (!doc) throw notFound('Hồ sơ ký không thuộc phiếu này');
    const s = db.get('SELECT * FROM esign_signers WHERE doc_id = ? AND user_id = ?', doc.id, req.user.id);
    if (!s || s.status !== 'pending' || s.role === 'approve') throw badRequest('Chưa đến lượt bạn ký hồ sơ này');
    if (d.forward && !svc.canHandle(req.user, j)) throw forbidden('Chỉ người đang xử lý hoặc quản lý quy trình được chuyển bước');
    if (d.forward && !svc.nextStepOf(j)) throw badRequest('Phiếu đang ở bước cuối — ký rồi chọn “Hoàn thành”');
    const signed = await ctx.esignService.sign(req, doc.id, { password: d.password, note: d.note, signature_id: d.signature_id });
    svc.tx(() => svc.hist(j.id, req.user.id, 'esign', `ký điện tử hồ sơ ${doc.code}`));
    let after = null;
    if (d.forward) {
      try { after = svc.tx(() => svc.forward(req.user, svc.get(j.id), { assignee_id: d.assignee_id || null, note: d.note ? `${d.note} (đã ký điện tử ${doc.code})` : `Đã ký điện tử ${doc.code}` })); } catch (e) {
        throw badRequest(`Đã ký hồ sơ ${doc.code} nhưng chưa chuyển bước được: ${e.message}`);
      }
    }
    audit.log(req, 'workflow_job.sign', 'workflow_job', j.id, `Ký điện tử ${doc.code}${d.forward ? ' và chuyển bước' : ''} phiếu ${j.code}`);
    res.json({ ok: true, esign: signed, forwarded: !!after, status: (after || svc.get(j.id)).status });
  }));

  // ------------------------------------------------------------------ Mẫu in Word theo quy trình
  r.get('/templates/:tid/print-templates', (req, res) => {
    const t = loadTpl(req);
    const rows = db.all(`SELECT p.*, f.original_name, f.size FROM wf_print_templates p LEFT JOIN files f ON f.id = p.file_id
                         WHERE p.template_id = ? AND p.deleted_at IS NULL ORDER BY p.sort_order, p.id`, t.id);
    res.json({ templates: canManageTpls(req.user) ? rows : rows.filter((x) => x.is_active), vars: printVars(t) });
  });
  r.get('/templates/:tid/print-templates/sample', (req, res) => {
    const t = loadTpl(req);
    const steps = new Map(svc.stepsOf(t.id).map((s) => [s.step_key, s]));
    const fields = t.fields.filter((f) => f.type !== 'title');
    const rows = [['Mã phiếu', '{{ma_phieu}}'], ['Số phiếu', '{{so_phieu}}'], ['Tiêu đề', '{{tieu_de}}'], ['Người tạo', '{{nguoi_tao}}, {{ngay_tao}}'],
      ['Trạng thái', '{{trang_thai}} — {{buoc_hien_tai}}'],
      ...fields.filter((f) => f.type !== 'table').flatMap((f) => [[`${f.label}${f.stage_key && steps.get(f.stage_key) ? ` (bước ${steps.get(f.stage_key).step_no})` : ''}`, `{{${f.key}}}`],
        ...((['money', 'currency'].includes(f.type) || (f.type === 'formula' && f.format === 'money')) ? [[`${f.label} (bằng chữ)`, `{{${f.key}_bang_chu}}`]] : [])]),
      ['Mã QR tra cứu', '{{ma_qr}}']];
    const loops = [
      ...fields.filter((f) => f.type === 'table').map((f) => ({ title: f.label, name: f.key, columns: (f.columns || []).map((c) => ({ label: c.label, key: c.key })),
        totals: (f.columns || []).filter((c) => ['number', 'money'].includes(c.type)).map((c) => ({ key: c.key, var: `{{${f.key}_tong_${c.key}}}` })) })),
      { title: 'Các bước xử lý', name: 'cac_buoc', columns: [{ label: 'Bước', key: 'buoc' }, { label: 'Người xử lý', key: 'nguoi_xu_ly' }, { label: 'Nhận lúc', key: 'nhan_luc' }, { label: 'Kết thúc', key: 'ket_thuc' }, { label: 'Kết quả, ghi chú', key: 'ket_qua' }] },
      { title: 'Thảo luận (in khi mẫu bật “in kèm thảo luận”)', name: 'thao_luan', columns: [{ label: 'Người viết', key: 'nguoi_viet' }, { label: 'Thời gian', key: 'thoi_gian' }, { label: 'Nội dung', key: 'noi_dung' }] },
    ];
    const buf = PK.sampleDocx({
      orgParent: ctx.settings.get('org.parent', 'Ủy ban nhân dân phường Bình Quới'), orgName: ctx.settings.get('org.name', 'Ban Quản lý dự án đầu tư xây dựng phường Bình Quới'),
      title: 'PHIẾU XỬ LÝ CÔNG VIỆC THEO QUY TRÌNH', subtitle: t.name, rows, loops,
      notes: ['Mẫu gợi ý do hệ thống tạo. Có thể sửa định dạng, thêm bớt biến (tên biến đặt trong cặp ngoặc nhọn kép); dòng bảng có biến bắt đầu bằng dấu # được lặp cho từng dòng dữ liệu.'],
    });
    PK.sendDocx(res, `mau-in-${unaccent(t.code || 'qt')}.docx`, buf);
  });
  function readTplFile(user, fileId) {
    const f = db.get('SELECT * FROM files WHERE id = ? AND deleted_at IS NULL', fileId);
    if (!f) throw badRequest('Không tìm thấy tệp mẫu');
    if (f.entity && f.entity !== 'workflow_print_tpl') throw badRequest('Tệp mẫu không hợp lệ');
    if (!f.entity && f.uploaded_by !== user.id) throw forbidden('Tệp mẫu không do bạn tải lên');
    if (!/\.docx$/i.test(f.original_name)) throw badRequest('Mẫu in phải là tệp Word .docx');
    let buf;
    try { buf = fs.readFileSync(files.absPath(f)); } catch (_) { throw badRequest('Tệp mẫu đã bị mất trên máy chủ'); }
    let vars;
    try { vars = PK.checkTemplate(buf); } catch (e) { throw badRequest(e.message); }
    return { f, vars };
  }
  r.post('/templates/:tid/print-templates', ah(async (req, res) => {
    if (!canManageTpls(req.user)) throw forbidden('Chỉ người thiết kế quy trình được thêm mẫu in');
    const t = loadTpl(req);
    const d = validate(req.body, { name: { type: 'string', required: true, max: 200, label: 'Tên mẫu in' }, description: { type: 'string', max: 1000 },
      file_id: { type: 'int', required: true, label: 'Tệp mẫu .docx' }, include_comments: { type: 'bool' } });
    const { f, vars } = readTplFile(req.user, d.file_id);
    const known = new Set(printVars(t).map((v) => v.var));
    const inner = new Set(['stt', 'buoc', 'nguoi_xu_ly', 'nhan_luc', 'ket_thuc', 'thoi_luong', 'ket_qua', 'ghi_chu', 'nguoi_viet', 'thoi_gian', 'noi_dung', ...t.fields.flatMap((x) => (x.columns || []).map((c) => c.key))]);
    const unknown = vars.filter((v) => !known.has(v) && !inner.has(v));
    const id = db.tx(() => {
      const pid = db.insert('wf_print_templates', { template_id: t.id, name: d.name, description: d.description || null, file_id: f.id, include_comments: d.include_comments ? 1 : 0,
        is_active: 1, sort_order: db.value('SELECT COALESCE(MAX(sort_order), 0) + 1 FROM wf_print_templates WHERE template_id = ?', t.id), created_by: req.user.id, created_at: T(), updated_at: T() });
      db.run(`UPDATE files SET entity = 'workflow_print_tpl', entity_id = ? WHERE id = ?`, pid, f.id);
      return pid;
    });
    audit.log(req, 'workflow_template.print_template', 'workflow_template', t.id, `Thêm mẫu in “${d.name}” cho quy trình ${t.name}`);
    res.json({ id, vars, unknown });
  }));
  r.put('/print-templates/:pid', ah(async (req, res) => {
    if (!canManageTpls(req.user)) throw forbidden('Chỉ người thiết kế quy trình được sửa mẫu in');
    const p = db.get('SELECT * FROM wf_print_templates WHERE id = ? AND deleted_at IS NULL', toInt(req.params.pid));
    if (!p) throw notFound('Không tìm thấy mẫu in');
    const d = validate(req.body, { name: { type: 'string', max: 200 }, description: { type: 'string', max: 1000 }, is_active: { type: 'bool' }, include_comments: { type: 'bool' },
      file_id: { type: 'int' }, sort_order: { type: 'int' } }, { partial: true });
    const upd = { updated_at: T() };
    for (const k of ['name', 'description', 'is_active', 'include_comments', 'sort_order']) if (d[k] !== undefined && d[k] !== null) upd[k] = d[k];
    let vars = null;
    db.tx(() => {
      if (d.file_id && d.file_id !== p.file_id) {
        const x = readTplFile(req.user, d.file_id); vars = x.vars;
        upd.file_id = x.f.id;
        db.run(`UPDATE files SET entity = 'workflow_print_tpl', entity_id = ? WHERE id = ?`, p.id, x.f.id);
        db.run('UPDATE files SET deleted_at = ? WHERE id = ?', T(), p.file_id);
      }
      db.update('wf_print_templates', p.id, upd);
    });
    audit.log(req, 'workflow_template.print_template_update', 'workflow_template', p.template_id, `Sửa mẫu in “${d.name || p.name}”`);
    res.json({ ok: true, vars });
  }));
  r.delete('/print-templates/:pid', ah(async (req, res) => {
    if (!canManageTpls(req.user)) throw forbidden('Chỉ người thiết kế quy trình được xóa mẫu in');
    const p = db.get('SELECT * FROM wf_print_templates WHERE id = ? AND deleted_at IS NULL', toInt(req.params.pid));
    if (!p) throw notFound('Không tìm thấy mẫu in');
    db.update('wf_print_templates', p.id, { deleted_at: T() });
    audit.log(req, 'workflow_template.print_template_delete', 'workflow_template', p.template_id, `Xóa mẫu in “${p.name}”`);
    res.json({ ok: true });
  }));
  r.get('/jobs/:id/print/:pid', ah(async (req, res) => {
    const j = loadJob(req);
    const t = svc.getTplAny(j.template_id);
    const p = db.get('SELECT * FROM wf_print_templates WHERE id = ? AND template_id = ? AND deleted_at IS NULL', toInt(req.params.pid), j.template_id);
    if (!p) throw notFound('Không tìm thấy mẫu in của quy trình này');
    const f = db.get('SELECT * FROM files WHERE id = ? AND deleted_at IS NULL', p.file_id);
    if (!f) throw notFound('Tệp mẫu in đã bị xóa');
    const buf = fs.readFileSync(files.absPath(f));
    const withComments = req.query.comments !== undefined ? req.query.comments === '1' : !!p.include_comments;
    const pd = buildPrintData(ctx, svc, req.user, j, t, { includeComments: withComments, baseUrl: `${req.protocol}://${req.get('host')}` });
    let out;
    try { out = await PK.renderWithQr(buf, pd.data, { qrText: pd.qrText, lookupText: pd.lookup }); } catch (e) { throw badRequest(`Không điền được mẫu in: ${e.message}`); }
    audit.log(req, 'workflow_job.print_docx', 'workflow_job', j.id, `In phiếu ${j.code} theo mẫu “${p.name}”${withComments ? ' (kèm thảo luận)' : ''}`);
    PK.sendDocx(res, `${j.code}-${unaccent(p.name).replace(/[^a-z0-9]+/g, '-')}.docx`, out.buffer);
  }));
}

module.exports = { routes, decorateJob, generalLocked, tablesList, printVars, buildPrintData };
