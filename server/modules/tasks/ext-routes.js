'use strict';
/**
 * Route mở rộng phân hệ Công việc: cấu hình, nhãn và cờ, trường tùy chỉnh của từng việc, sửa ngày hoàn thành thực tế,
 * phụ thuộc công việc, chế độ xem đã lưu, thao tác hàng loạt, nhập từ Excel, nhân viên của tôi, ma trận Eisenhower,
 * báo cáo thời lượng định mức, xuất Gantt ra Excel.
 * Khai báo route tĩnh: r.param('id') ở index.js chỉ khớp :id là số nên các đường dẫn tĩnh không bị nhầm.
 */
const { ah, validate, badRequest, forbidden, notFound, toInt, sendCsv, now, today, unaccent } = require('../../core/http');
const { buildXlsx, readXlsx, excelSerialToYmd } = require('../../lib/xlsx');
const { DEP_TYPES, LABEL_TONES, STATUS_TEXT, parseJson } = require('./ext-service');

const PRIORITY = { low: 'Thấp', normal: 'Bình thường', high: 'Cao', urgent: 'Khẩn' };
const OPEN = ['todo', 'doing', 'review'];

function sendXlsx(res, filename, sheets) {
  const buf = buildXlsx(sheets);
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`);
  res.send(buf);
}
/** Chuẩn hóa hạn: chỉ có ngày thì là 17:00 cùng ngày. */
function normDue(v) {
  if (v === null || v === undefined || v === '') return null;
  const s = String(v).trim().replace('T', ' ');
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return `${s} 17:00:00`;
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(s)) return `${s}:00`;
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(s)) return s;
  throw badRequest('Hạn hoàn thành không hợp lệ');
}
const fmtD = (s) => (s ? `${String(s).slice(8, 10)}/${String(s).slice(5, 7)}/${String(s).slice(0, 4)}` : '');

function extRoutes(r, ctx, shared) {
  const { db, rbac, audit, notify, auth, calendar } = ctx;
  const svc = ctx.tasksService;
  const ext = ctx.tasksExt;
  const { listQuery, LIST_SQL, decorate, loadTask, notifyTask } = shared;
  const T = () => now();
  const canConfig = (u) => rbac.can(u, 'tasks.config');

  // ================================================================ CẤU HÌNH CHUNG
  r.get('/config', (req, res) => {
    res.json({ ...ext.config(), can_edit: canConfig(req.user), field_types: require('./ext-service').FIELD_TYPES, dep_types: DEP_TYPES, label_tones: LABEL_TONES });
  });
  r.put('/config', auth.requirePerm('tasks.config'), ah(async (req, res) => {
    const data = validate(req.body, {
      code_prefix: { type: 'string', max: 6, pattern: /^[A-Za-z]{1,6}$/, label: 'Tiền tố mã công việc' },
      require_due: { type: 'bool' }, require_description: { type: 'bool' },
      hours_per_day: { type: 'number', min: 1, max: 24, label: 'Số giờ làm việc một ngày' },
      spi_warn: { type: 'number', min: 0.5, max: 1, label: 'Ngưỡng chỉ số tiến độ SPI' },
    }, { partial: true });
    for (const [k, v] of Object.entries(data)) {
      if (v === null || v === '') continue;
      const val = k === 'code_prefix' ? String(v).toUpperCase() : (k === 'require_due' || k === 'require_description') ? !!v : v;
      ctx.settings.set(`tasks.${k}`, val, req.user.id);
    }
    audit.log(req, 'tasks.config', 'settings', null, 'Cập nhật cấu hình phân hệ công việc', data);
    res.json({ ok: true, config: ext.config() });
  }));

  // ================================================================ NHÃN
  r.get('/labels', (req, res) => {
    const counts = new Map(db.all(`SELECT ll.label_id, COUNT(*) AS n FROM task_label_links ll JOIN tasks t ON t.id = ll.task_id AND t.deleted_at IS NULL GROUP BY ll.label_id`).map((x) => [x.label_id, x.n]));
    res.json(ext.labels().map((l) => ({ ...l, task_count: counts.get(l.id) || 0, can_manage: l.created_by === req.user.id || canConfig(req.user) })));
  });
  const labelSchema = {
    name: { type: 'string', required: true, max: 60, label: 'Tên nhãn' },
    tone: { type: 'enum', values: LABEL_TONES, label: 'Màu nhãn' }, description: { type: 'string', max: 300 },
  };
  r.post('/labels', auth.requirePerm('tasks.create'), ah(async (req, res) => {
    const data = validate(req.body, labelSchema);
    if (db.get('SELECT 1 FROM task_labels WHERE deleted_at IS NULL AND lower(name) = lower(?)', data.name)) throw badRequest('Đã có nhãn cùng tên');
    const id = db.insert('task_labels', { ...data, tone: data.tone || 'blue', created_by: req.user.id, created_at: T(), updated_at: T() });
    audit.log(req, 'task_label.create', 'task_label', id, `Tạo nhãn ${data.name}`);
    res.json({ id });
  }));
  const loadLabel = (req) => {
    const l = db.get('SELECT * FROM task_labels WHERE id = ? AND deleted_at IS NULL', toInt(req.params.lid));
    if (!l) throw notFound('Không tìm thấy nhãn');
    if (l.created_by !== req.user.id && !canConfig(req.user)) throw forbidden('Chỉ người tạo nhãn hoặc người cấu hình phân hệ được sửa nhãn');
    return l;
  };
  r.put('/labels/:lid', ah(async (req, res) => {
    const l = loadLabel(req);
    const data = validate(req.body, labelSchema, { partial: true });
    if (data.name === '' || data.name === null) throw badRequest('Tên nhãn là bắt buộc');
    if (data.name && db.get('SELECT 1 FROM task_labels WHERE deleted_at IS NULL AND lower(name) = lower(?) AND id <> ?', data.name, l.id)) throw badRequest('Đã có nhãn cùng tên');
    db.update('task_labels', l.id, { ...data, updated_at: T() });
    audit.log(req, 'task_label.update', 'task_label', l.id, `Sửa nhãn ${l.name}`, data);
    res.json({ ok: true });
  }));
  r.delete('/labels/:lid', ah(async (req, res) => {
    const l = loadLabel(req);
    db.tx(() => { db.update('task_labels', l.id, { deleted_at: T() }); db.run('DELETE FROM task_label_links WHERE label_id = ?', l.id); });
    audit.log(req, 'task_label.delete', 'task_label', l.id, `Xóa nhãn ${l.name}`);
    res.json({ ok: true });
  }));

  // ================================================================ NHÃN, CỜ, TRƯỜNG TÙY CHỈNH CỦA MỘT CÔNG VIỆC
  const loadWorkable = (req) => {
    const t = loadTask(req);
    if (!svc.canWork(req.user, t)) throw forbidden('Chỉ người chủ trì, người giao việc hoặc quản lý dự án được cập nhật');
    if (ext.lockedFor(req.user, t)) throw forbidden('Công việc đã hoàn thành, dự án khóa sửa kết quả');
    return t;
  };
  r.put('/:id/labels', ah(async (req, res) => {
    const t = loadWorkable(req);
    const { labels } = validate(req.body, { labels: { type: 'array', of: 'int', required: true, label: 'Nhãn' } });
    const ids = db.tx(() => ext.setLabels(t.id, labels));
    const names = ext.labels().filter((l) => ids.includes(l.id)).map((l) => l.name);
    svc.hist(t.id, req.user.id, 'labels', names.length ? `gắn nhãn: ${names.join(', ')}` : 'bỏ mọi nhãn');
    audit.log(req, 'task.labels', 'task', t.id, `Gắn nhãn: ${t.title}`, { labels: ids });
    res.json({ ok: true, labels: ids });
  }));
  r.put('/:id/flags', ah(async (req, res) => {
    const t = loadWorkable(req);
    const data = validate(req.body, { is_urgent: { type: 'bool' }, is_important: { type: 'bool' } }, { partial: true });
    const upd = { updated_at: T() };
    const txt = [];
    if (data.is_urgent !== undefined && data.is_urgent !== t.is_urgent) { upd.is_urgent = data.is_urgent; txt.push(data.is_urgent ? 'đánh dấu khẩn cấp' : 'bỏ cờ khẩn cấp'); }
    if (data.is_important !== undefined && data.is_important !== t.is_important) { upd.is_important = data.is_important; txt.push(data.is_important ? 'đánh dấu quan trọng' : 'bỏ cờ quan trọng'); }
    db.update('tasks', t.id, upd);
    if (txt.length) svc.hist(t.id, req.user.id, 'flags', txt.join(', '));
    audit.log(req, 'task.flags', 'task', t.id, `Cờ ưu tiên: ${t.title}`, data);
    res.json({ ok: true });
  }));
  r.put('/:id/fields', ah(async (req, res) => {
    const t = loadWorkable(req);
    if (!t.project_id) throw badRequest('Công việc không thuộc dự án nên không có trường tùy chỉnh');
    const { fields } = validate(req.body, { fields: { type: 'json', required: true, label: 'Trường tùy chỉnh' } });
    if (!fields || typeof fields !== 'object' || Array.isArray(fields)) throw badRequest('Trường tùy chỉnh không hợp lệ');
    const changed = db.tx(() => ext.saveFieldValues(req.user, t, fields, { enforceRequired: true }));
    if (changed.length) {
      svc.hist(t.id, req.user.id, 'fields', `cập nhật ${changed.join(', ')}`);
      db.run('UPDATE tasks SET updated_at = ? WHERE id = ?', T(), t.id);
    }
    audit.log(req, 'task.fields', 'task', t.id, `Cập nhật trường tùy chỉnh: ${t.title}`, { fields: changed });
    res.json({ ok: true, changed });
  }));

  // ================================================================ SỬA NGÀY HOÀN THÀNH THỰC TẾ (bắt buộc lý do, lưu lịch sử)
  r.post('/:id/completed-at', ah(async (req, res) => {
    const t = loadTask(req);
    if (!svc.canManage(req.user, t)) throw forbidden('Chỉ người giao việc hoặc quản lý dự án được sửa ngày hoàn thành');
    if (ext.lockedFor(req.user, t)) throw forbidden('Dự án khóa sửa kết quả sau khi hoàn thành: chỉ quản lý dự án được sửa');
    if (t.status !== 'done') throw badRequest('Chỉ sửa ngày hoàn thành của công việc đã hoàn thành');
    const data = validate(req.body, {
      completed_at: { type: 'datetime', required: true, label: 'Ngày hoàn thành thực tế' },
      reason: { type: 'string', required: true, max: 2000, label: 'Lý do điều chỉnh' },
    });
    let v = data.completed_at;
    if (v.length === 10) v = `${v} 17:00:00`;
    if (v > T()) throw badRequest('Ngày hoàn thành thực tế không được sau thời điểm hiện tại');
    if (t.start_date && v.slice(0, 10) < t.start_date) throw badRequest('Ngày hoàn thành thực tế không được trước ngày bắt đầu');
    const old = t.submitted_at || t.completed_at;
    db.tx(() => {
      const upd = { updated_at: T() };
      if (t.submitted_at) upd.submitted_at = v;
      if (!t.completed_at || t.completed_at < v || !t.submitted_at) upd.completed_at = v;
      db.update('tasks', t.id, upd);
      db.insert('task_completion_edits', { task_id: t.id, old_value: old, new_value: v, reason: data.reason, user_id: req.user.id, created_at: T() });
      svc.hist(t.id, req.user.id, 'completed_at', `điều chỉnh ngày hoàn thành thực tế từ ${old ? `${old.slice(11, 16)} ${fmtD(old)}` : 'trống'} thành ${v.slice(11, 16)} ${fmtD(v)}. Lý do: ${data.reason}`);
    });
    notifyTask(t, [t.assignee_id, t.assigner_id], `${req.user.full_name} điều chỉnh ngày hoàn thành thực tế`, data.reason, req.user.id);
    audit.log(req, 'task.completed_at', 'task', t.id, `Điều chỉnh ngày hoàn thành: ${t.title}`, { old, new: v, reason: data.reason });
    res.json({ ok: true });
  }));

  // ================================================================ PHỤ THUỘC CÔNG VIỆC
  /** ?project_id= (toàn bộ phụ thuộc của dự án) hoặc ?ids=1,2,3 (phụ thuộc giữa các việc đang hiển thị). */
  r.get('/deps', (req, res) => {
    if (req.query.project_id) {
      const p = svc.getProject(toInt(req.query.project_id));
      if (!p || !svc.canViewProject(req.user, p)) throw notFound('Không tìm thấy dự án hoặc bạn không có quyền');
      const ids = db.all('SELECT id FROM tasks WHERE project_id = ? AND deleted_at IS NULL', p.id).map((x) => x.id);
      return res.json(ext.depsForIds(ids));
    }
    const ids = String(req.query.ids || '').split(',').map(Number).filter(Number.isInteger).slice(0, 2000);
    const visible = ids.filter((id) => svc.canView(req.user, svc.get(id)));
    res.json(ext.depsForIds(visible));
  });
  const depSchema = {
    predecessor_id: { type: 'int', required: true, label: 'Công việc trước' },
    type: { type: 'enum', values: Object.keys(DEP_TYPES), label: 'Kiểu phụ thuộc' },
    lag_days: { type: 'int', min: -365, max: 365, label: 'Số ngày trễ' },
  };
  r.post('/:id/deps', ah(async (req, res) => {
    const succ = loadTask(req);
    if (!succ.project_id) throw badRequest('Chỉ thiết lập phụ thuộc cho công việc thuộc dự án');
    if (!svc.canManage(req.user, succ)) throw forbidden('Chỉ người giao việc hoặc quản lý dự án được thiết lập phụ thuộc');
    if (ext.lockedFor(req.user, succ)) throw forbidden('Công việc đã khóa kết quả');
    const data = validate(req.body, depSchema);
    const pred = svc.get(data.predecessor_id);
    if (!pred || !svc.canView(req.user, pred)) throw notFound('Không tìm thấy công việc trước');
    if (pred.project_id !== succ.project_id) throw badRequest('Hai công việc phải thuộc cùng một dự án');
    if (db.get('SELECT 1 FROM task_dependencies WHERE predecessor_id = ? AND successor_id = ?', pred.id, succ.id)) throw badRequest('Phụ thuộc này đã có');
    if (db.get('SELECT 1 FROM task_dependencies WHERE predecessor_id = ? AND successor_id = ?', succ.id, pred.id) || ext.wouldCycle(pred.id, succ.id)) {
      throw badRequest('Không thể thêm: phụ thuộc này tạo thành vòng lặp (công việc gián tiếp phụ thuộc vào chính nó)');
    }
    const type = data.type || 'FS';
    let shifted = [];
    const id = db.tx(() => {
      const did = db.insert('task_dependencies', { project_id: succ.project_id, predecessor_id: pred.id, successor_id: succ.id, type, lag_days: data.lag_days || 0, created_by: req.user.id, created_at: T() });
      const txt = `${DEP_TYPES[type]}${data.lag_days ? `, trễ ${data.lag_days} ngày` : ''}`;
      svc.hist(succ.id, req.user.id, 'dep.add', `thêm công việc trước ${ext.codeOf(pred.id)} (${txt})`);
      svc.hist(pred.id, req.user.id, 'dep.add', `thêm công việc sau ${ext.codeOf(succ.id)} (${txt})`);
      ext.projHist(succ.project_id, req.user.id, 'dep', `thiết lập ${ext.codeOf(pred.id)} trước ${ext.codeOf(succ.id)} (${txt})`);
      shifted = ext.autoShift(req.user, pred.id);
      return did;
    });
    audit.log(req, 'task.dep.add', 'task', succ.id, `Thêm phụ thuộc ${ext.codeOf(pred.id)} trước ${ext.codeOf(succ.id)}`, { type, lag_days: data.lag_days || 0 });
    res.json({ id, shifted, warnings: ext.dateViolations(svc.get(succ.id)) });
  }));
  const loadDep = (req) => {
    const d = db.get('SELECT * FROM task_dependencies WHERE id = ?', toInt(req.params.did));
    if (!d) throw notFound('Không tìm thấy phụ thuộc');
    const succ = svc.get(d.successor_id);
    if (!succ || !svc.canManage(req.user, succ)) throw forbidden('Chỉ người giao việc hoặc quản lý dự án được sửa phụ thuộc');
    if (ext.lockedFor(req.user, succ)) throw forbidden('Công việc đã khóa kết quả');
    return { d, succ };
  };
  r.put('/deps/:did', ah(async (req, res) => {
    const { d, succ } = loadDep(req);
    const data = validate(req.body, { type: depSchema.type, lag_days: depSchema.lag_days }, { partial: true });
    let shifted = [];
    db.tx(() => {
      db.update('task_dependencies', d.id, data);
      svc.hist(succ.id, req.user.id, 'dep.update', `sửa phụ thuộc với ${ext.codeOf(d.predecessor_id)} (${DEP_TYPES[data.type || d.type]}, trễ ${data.lag_days ?? d.lag_days} ngày)`);
      shifted = ext.autoShift(req.user, d.predecessor_id);
    });
    audit.log(req, 'task.dep.update', 'task', succ.id, `Sửa phụ thuộc #${d.id}`, data);
    res.json({ ok: true, shifted, warnings: ext.dateViolations(svc.get(succ.id)) });
  }));
  r.delete('/deps/:did', ah(async (req, res) => {
    const { d, succ } = loadDep(req);
    db.tx(() => {
      db.run('DELETE FROM task_dependencies WHERE id = ?', d.id);
      svc.hist(succ.id, req.user.id, 'dep.remove', `bỏ phụ thuộc với công việc trước ${ext.codeOf(d.predecessor_id)}`);
      svc.hist(d.predecessor_id, req.user.id, 'dep.remove', `bỏ phụ thuộc với công việc sau ${ext.codeOf(succ.id)}`);
    });
    audit.log(req, 'task.dep.remove', 'task', succ.id, `Bỏ phụ thuộc #${d.id}`);
    res.json({ ok: true });
  }));

  // ================================================================ CHẾ ĐỘ XEM ĐÃ LƯU (của từng người)
  r.get('/views', (req, res) => {
    const scope = req.query.scope === 'project' ? 'project' : 'list';
    const rows = scope === 'project'
      ? db.all('SELECT * FROM task_views WHERE user_id = ? AND scope = ? AND project_id = ? ORDER BY sort_order, id', req.user.id, scope, toInt(req.query.project_id) || -1)
      : db.all('SELECT * FROM task_views WHERE user_id = ? AND scope = ? ORDER BY sort_order, id', req.user.id, scope);
    res.json(rows.map((v) => ({ ...v, config: parseJson(v.config, {}) })));
  });
  const viewSchema = {
    name: { type: 'string', required: true, max: 120, label: 'Tên chế độ xem' },
    scope: { type: 'enum', values: ['list', 'project'] }, project_id: { type: 'int' },
    config: { type: 'json', label: 'Cấu hình' }, sort_order: { type: 'int' },
  };
  const cleanConfig = (c) => {
    if (c === undefined) return undefined;
    if (!c || typeof c !== 'object' || Array.isArray(c)) throw badRequest('Cấu hình chế độ xem không hợp lệ');
    const s = JSON.stringify(c);
    if (s.length > 10000) throw badRequest('Cấu hình chế độ xem quá lớn');
    return s;
  };
  r.post('/views', ah(async (req, res) => {
    const data = validate(req.body, viewSchema);
    const scope = data.scope || 'list';
    if (scope === 'project') {
      const p = svc.getProject(data.project_id);
      if (!p || !svc.canViewProject(req.user, p)) throw notFound('Không tìm thấy dự án');
    }
    if (db.value('SELECT COUNT(*) FROM task_views WHERE user_id = ?', req.user.id) >= 100) throw badRequest('Mỗi người lưu tối đa 100 chế độ xem');
    const max = db.value('SELECT COALESCE(MAX(sort_order), 0) FROM task_views WHERE user_id = ?', req.user.id);
    const id = db.insert('task_views', { user_id: req.user.id, name: data.name, scope, project_id: scope === 'project' ? data.project_id : null, config: cleanConfig(data.config || {}), sort_order: max + 1, created_at: T(), updated_at: T() });
    audit.log(req, 'task_view.create', 'task_view', id, `Lưu chế độ xem ${data.name}`);
    res.json({ id });
  }));
  const loadView = (req) => {
    const v = db.get('SELECT * FROM task_views WHERE id = ?', toInt(req.params.vid));
    if (!v || v.user_id !== req.user.id) throw notFound('Không tìm thấy chế độ xem');
    return v;
  };
  r.put('/views/:vid', ah(async (req, res) => {
    const v = loadView(req);
    const data = validate(req.body, { name: viewSchema.name, config: viewSchema.config, sort_order: viewSchema.sort_order }, { partial: true });
    if (data.name === '' || data.name === null) throw badRequest('Tên chế độ xem là bắt buộc');
    db.update('task_views', v.id, { name: data.name, config: cleanConfig(data.config), sort_order: data.sort_order, updated_at: T() });
    audit.log(req, 'task_view.update', 'task_view', v.id, `Sửa chế độ xem ${v.name}`);
    res.json({ ok: true });
  }));
  r.post('/views/:vid/duplicate', ah(async (req, res) => {
    const v = loadView(req);
    const name = String((req.body && req.body.name) || `${v.name} (bản sao)`).trim().slice(0, 120) || `${v.name} (bản sao)`;
    const max = db.value('SELECT COALESCE(MAX(sort_order), 0) FROM task_views WHERE user_id = ?', req.user.id);
    const id = db.insert('task_views', { user_id: req.user.id, name, scope: v.scope, project_id: v.project_id, config: v.config, sort_order: max + 1, created_at: T(), updated_at: T() });
    audit.log(req, 'task_view.duplicate', 'task_view', id, `Nhân bản chế độ xem ${v.name}`);
    res.json({ id });
  }));
  r.delete('/views/:vid', ah(async (req, res) => {
    const v = loadView(req);
    db.run('DELETE FROM task_views WHERE id = ?', v.id);
    audit.log(req, 'task_view.delete', 'task_view', v.id, `Xóa chế độ xem ${v.name}`);
    res.json({ ok: true });
  }));

  // ================================================================ THAO TÁC HÀNG LOẠT (kiểm quyền từng việc)
  const BULK_ACTIONS = ['status', 'due', 'assignee', 'followers', 'move', 'delete', 'labels', 'flags'];
  r.post('/bulk', ah(async (req, res) => {
    const b = validate(req.body, {
      ids: { type: 'array', of: 'int', required: true, label: 'Danh sách công việc' },
      action: { type: 'enum', values: BULK_ACTIONS, required: true, label: 'Thao tác' },
      status: { type: 'enum', values: ['todo', 'doing', 'done', 'cancelled', 'reopen'], label: 'Trạng thái' },
      note: { type: 'string', max: 2000 }, quality: { type: 'enum', values: ['dat', 'khong_dat'] },
      due_mode: { type: 'enum', values: ['set', 'shift'] }, due_date: { type: 'string', max: 25 }, shift_days: { type: 'int', min: -365, max: 365 },
      assignee_id: { type: 'int' }, user_ids: { type: 'array', of: 'int' },
      project_id: { type: 'int' }, section_id: { type: 'int' },
      labels: { type: 'array', of: 'int' }, label_mode: { type: 'enum', values: ['add', 'remove', 'set'] },
      is_urgent: { type: 'bool' }, is_important: { type: 'bool' },
    }, { partial: true });
    const ids = [...new Set(b.ids || [])];
    if (!ids.length) throw badRequest('Chưa chọn công việc nào');
    if (ids.length > 500) throw badRequest('Mỗi lần thao tác tối đa 500 công việc');
    const me = req.user;
    // Kiểm tra tham số chung trước khi chạy
    let dueAbs = null;
    if (b.action === 'status' && !b.status) throw badRequest('Chưa chọn trạng thái');
    if (b.action === 'status' && b.status === 'cancelled' && !b.note) throw badRequest('Cần nhập lý do hủy');
    if (b.action === 'due') {
      if ((b.due_mode || 'set') === 'set') { dueAbs = b.due_date ? normDue(b.due_date) : null; if (!dueAbs) throw badRequest('Chưa nhập hạn mới'); }
      else if (!b.shift_days) throw badRequest('Chưa nhập số ngày dời');
    }
    let assignee = null;
    if (b.action === 'assignee') {
      assignee = b.assignee_id ? db.get(`SELECT id, full_name FROM users WHERE id = ? AND status = 'active' AND deleted_at IS NULL`, b.assignee_id) : null;
      if (!assignee) throw badRequest('Người chủ trì mới không hợp lệ');
    }
    if (b.action === 'followers' && !(b.user_ids || []).length) throw badRequest('Chưa chọn người theo dõi');
    let target = null;
    if (b.action === 'move') {
      if (b.project_id) {
        target = svc.getProject(b.project_id);
        if (!target || !svc.canViewProject(me, target)) throw notFound('Không tìm thấy dự án đích');
        if (target.status !== 'active') throw badRequest('Dự án đích đã đóng');
      }
      if (b.section_id && (!target || !db.get('SELECT 1 FROM task_sections WHERE id = ? AND project_id = ?', b.section_id, target.id))) throw badRequest('Nhóm việc không thuộc dự án đích');
    }
    if (b.action === 'labels' && !(b.labels || []).length && b.label_mode !== 'set') throw badRequest('Chưa chọn nhãn');

    const ok = []; const failed = [];
    const notifyMap = new Map(); // userId → [tiêu đề]
    const addNotify = (uid, t) => { if (!uid || uid === me.id) return; if (!notifyMap.has(uid)) notifyMap.set(uid, []); notifyMap.get(uid).push(t.title); };
    const events = [];
    for (const id of ids) {
      const t = svc.get(id);
      try {
        if (!t || !svc.canView(me, t)) throw notFound('Không tìm thấy hoặc không có quyền xem');
        const manage = svc.canManage(me, t);
        const locked = ext.lockedFor(me, t);
        const needManage = () => { if (!manage) throw forbidden('Bạn không phải người giao việc hoặc quản lý dự án'); if (locked) throw forbidden('Đã hoàn thành, dự án khóa kết quả'); };
        const warnings = [];
        db.tx(() => {
          switch (b.action) {
            case 'status': {
              const to = b.status;
              if (to === 'doing') {
                if (t.status !== 'todo') throw badRequest('Chỉ bắt đầu việc chưa thực hiện');
                if (!svc.canWork(me, t) && !svc.isCollaborator(me, t)) throw forbidden('Bạn không tham gia công việc này');
                warnings.push(...ext.enforceOrder(me, t, 'start'));
                db.update('tasks', t.id, { status: 'doing', updated_at: T() });
                svc.hist(t.id, me.id, 'start', 'bắt đầu thực hiện (thao tác hàng loạt)');
              } else if (to === 'todo') {
                if (t.status !== 'doing') throw badRequest('Chỉ chuyển về chưa thực hiện từ trạng thái đang thực hiện');
                if (!svc.canWork(me, t)) throw forbidden('Bạn không phải người chủ trì');
                db.update('tasks', t.id, { status: 'todo', updated_at: T() });
                svc.hist(t.id, me.id, 'status', 'chuyển trạng thái thành Chưa thực hiện (thao tác hàng loạt)');
              } else if (to === 'done') {
                if (!['todo', 'doing', 'review'].includes(t.status)) throw badRequest('Công việc không còn mở');
                const selfApprove = !t.require_approval || t.assigner_id === t.assignee_id;
                if (!manage && !(svc.canWork(me, t) && selfApprove)) throw forbidden('Việc cần người giao duyệt kết quả; hãy báo cáo kết quả từng việc');
                const open = db.value(`SELECT COUNT(*) FROM tasks WHERE parent_id = ? AND deleted_at IS NULL AND status IN ('todo','doing','review')`, t.id);
                if (open) throw badRequest(`Còn ${open} công việc con chưa hoàn thành`);
                warnings.push(...ext.enforceOrder(me, t, 'finish'));
                const n = T();
                const approved = manage && t.require_approval && t.assigner_id !== t.assignee_id;
                db.update('tasks', t.id, {
                  status: 'done', progress: 100, completed_at: n, submitted_at: t.submitted_at || n, updated_at: n,
                  result: t.result || b.note || 'Hoàn thành (cập nhật hàng loạt)',
                  ...(approved ? { quality: b.quality || 'dat', approved_by: me.id, approved_at: n, quality_note: b.note || null } : {}),
                });
                svc.hist(t.id, me.id, approved ? 'approve' : 'submit', `hoàn thành (thao tác hàng loạt)${approved ? `, chất lượng: ${(b.quality || 'dat') === 'dat' ? 'Đạt' : 'Không đạt'}` : ''}${b.note ? `: ${b.note}` : ''}`);
                events.push(['task.done', t]);
              } else if (to === 'cancelled') {
                needManage();
                if (t.status === 'cancelled') throw badRequest('Công việc đã hủy');
                db.update('tasks', t.id, { status: 'cancelled', updated_at: T() });
                svc.hist(t.id, me.id, 'cancel', `hủy công việc (thao tác hàng loạt): ${b.note}`);
              } else if (to === 'reopen') {
                needManage();
                if (!['done', 'cancelled'].includes(t.status)) throw badRequest('Công việc đang mở');
                db.update('tasks', t.id, { status: 'doing', completed_at: null, updated_at: T() });
                svc.hist(t.id, me.id, 'reopen', 'mở lại công việc (thao tác hàng loạt)');
              }
              break;
            }
            case 'due': {
              needManage();
              if (!OPEN.includes(t.status)) throw badRequest('Chỉ đổi hạn công việc đang mở');
              let nd = dueAbs;
              if (!nd) { if (!t.due_date) throw badRequest('Công việc chưa có hạn để dời'); nd = ext.shiftDate(t.due_date, b.shift_days); }
              if (t.start_date && nd.slice(0, 10) < t.start_date) throw badRequest('Hạn mới trước ngày bắt đầu');
              db.update('tasks', t.id, { due_date: nd, reminded_at: null, overdue_notified_at: null, updated_at: T() });
              svc.hist(t.id, me.id, 'update', `đổi hạn hoàn thành thành ${nd.slice(11, 16)} ${fmtD(nd)} (thao tác hàng loạt)`);
              ext.autoShift(me, t.id);
              addNotify(t.assignee_id, t);
              break;
            }
            case 'assignee': {
              needManage();
              if (!OPEN.includes(t.status)) throw badRequest('Chỉ đổi người chủ trì của công việc đang mở');
              if (t.assignee_id === assignee.id) throw badRequest('Người chủ trì không đổi');
              db.update('tasks', t.id, { assignee_id: assignee.id, department_id: svc.deptOf(assignee.id), updated_at: T() });
              db.run(`DELETE FROM task_participants WHERE task_id = ? AND user_id = ? AND role = 'collaborator'`, t.id, assignee.id);
              svc.hist(t.id, me.id, 'update', `chuyển người chủ trì cho ${assignee.full_name} (thao tác hàng loạt)`);
              addNotify(assignee.id, t);
              break;
            }
            case 'followers': {
              if (!manage && !svc.canWork(me, t)) throw forbidden('Bạn không phải người giao việc, người chủ trì hoặc quản lý dự án');
              const valid = db.all(`SELECT id FROM users WHERE status = 'active' AND deleted_at IS NULL AND id IN (${b.user_ids.map(() => '?').join(',')})`, ...b.user_ids).map((x) => x.id);
              let added = 0;
              for (const uid of valid) added += db.run(`INSERT OR IGNORE INTO task_participants (task_id, user_id, role) VALUES (?, ?, 'follower')`, t.id, uid).changes;
              if (added) svc.hist(t.id, me.id, 'update', `thêm ${added} người theo dõi (thao tác hàng loạt)`);
              break;
            }
            case 'move': {
              needManage();
              if (t.parent_id) throw badRequest('Công việc con đi theo công việc cha');
              const pid = target ? target.id : null;
              if (pid === (t.project_id || null) && (b.section_id || null) === (t.section_id || null)) throw badRequest('Không có thay đổi');
              if (pid !== (t.project_id || null)) {
                ext.checkRequired({ due_date: t.due_date, description: t.description }, pid);
                db.update('tasks', t.id, { project_id: pid, section_id: b.section_id || null, updated_at: T() });
                ext.clearFieldValues(t.id);
                db.run('DELETE FROM task_dependencies WHERE predecessor_id = ? OR successor_id = ?', t.id, t.id);
                for (const s of db.all('SELECT id FROM tasks WHERE parent_id = ? AND deleted_at IS NULL', t.id)) {
                  db.update('tasks', s.id, { project_id: pid, section_id: null, updated_at: T() });
                  ext.clearFieldValues(s.id);
                  db.run('DELETE FROM task_dependencies WHERE predecessor_id = ? OR successor_id = ?', s.id, s.id);
                }
                svc.hist(t.id, me.id, 'update', pid ? `chuyển sang dự án ${target.name} (thao tác hàng loạt)` : 'bỏ khỏi dự án (thao tác hàng loạt)');
              } else {
                db.update('tasks', t.id, { section_id: b.section_id || null, updated_at: T() });
                svc.hist(t.id, me.id, 'update', 'chuyển nhóm việc (thao tác hàng loạt)');
              }
              break;
            }
            case 'delete': {
              needManage();
              db.run('UPDATE tasks SET deleted_at = ? WHERE id = ? OR parent_id = ?', T(), t.id, t.id);
              break;
            }
            case 'labels': {
              if (!manage && !svc.canWork(me, t)) throw forbidden('Bạn không phải người giao việc, người chủ trì hoặc quản lý dự án');
              if (locked) throw forbidden('Đã hoàn thành, dự án khóa kết quả');
              const cur = new Set(ext.labelIdsOf(t.id));
              const mode = b.label_mode || 'add';
              let next;
              if (mode === 'set') next = b.labels || [];
              else if (mode === 'remove') next = [...cur].filter((x) => !(b.labels || []).includes(x));
              else next = [...cur, ...(b.labels || [])];
              ext.setLabels(t.id, next);
              svc.hist(t.id, me.id, 'labels', 'cập nhật nhãn (thao tác hàng loạt)');
              break;
            }
            case 'flags': {
              if (!manage && !svc.canWork(me, t)) throw forbidden('Bạn không phải người giao việc, người chủ trì hoặc quản lý dự án');
              if (locked) throw forbidden('Đã hoàn thành, dự án khóa kết quả');
              const upd = { updated_at: T() };
              if (b.is_urgent !== undefined && b.is_urgent !== null) upd.is_urgent = b.is_urgent;
              if (b.is_important !== undefined && b.is_important !== null) upd.is_important = b.is_important;
              db.update('tasks', t.id, upd);
              svc.hist(t.id, me.id, 'flags', 'cập nhật cờ khẩn cấp, quan trọng (thao tác hàng loạt)');
              break;
            }
            default: break;
          }
        });
        // Sự kiện đổi trạng thái (sau khi ghi)
        if (b.action === 'status') {
          const fresh = svc.get(t.id);
          if (fresh && fresh.status !== t.status) ctx.events.emit('task.status', { task: fresh, from: t.status, to: fresh.status, user: me });
          if (fresh && b.status !== 'doing') addNotify(t.assignee_id === me.id ? t.assigner_id : t.assignee_id, t);
        }
        ok.push({ id: t.id, code: ext.codeOf(t.id), warnings });
      } catch (e) {
        // Không lộ tên việc mà người thao tác không được xem.
        failed.push({ id, code: ext.codeOf(id), title: t && svc.canView(me, t) ? t.title : '', error: e.message });
      }
    }
    for (const [name, t] of events) ext.emitLater(name, t.id, me.id, (x) => x.status === 'done');
    const ACT = { status: 'đổi trạng thái', due: 'đổi hạn hoàn thành', assignee: 'giao người chủ trì mới', followers: 'thêm người theo dõi', move: 'chuyển dự án, nhóm việc', delete: 'xóa', labels: 'cập nhật nhãn', flags: 'cập nhật cờ ưu tiên' };
    for (const [uid, titles] of notifyMap) {
      notify.send([uid], {
        type: 'task.bulk', title: `${me.full_name} ${ACT[b.action]} ${titles.length} công việc liên quan đến bạn`,
        body: titles.slice(0, 5).join('; ') + (titles.length > 5 ? '…' : ''), link: '/tasks?scope=involved', actorId: me.id,
      });
    }
    audit.log(req, `task.bulk.${b.action}`, 'task', null, `Thao tác hàng loạt (${ACT[b.action]}): ${ok.length} thành công, ${failed.length} không thực hiện được`, { ids: ok.map((x) => x.id), failed: failed.map((x) => x.id), status: b.status });
    res.json({ ok: ok.length, done: ok, failed });
  }));

  // ================================================================ NHẬP CÔNG VIỆC TỪ EXCEL
  const HEADERS = [
    ['title', 'Tên công việc (*)', ['ten cong viec', 'cong viec', 'ten', 'noi dung cong viec']],
    ['parent', 'Việc cha', ['viec cha', 'cong viec cha', 'ma viec cha', 'thuoc viec']],
    ['assignee', 'Người chủ trì (tên đăng nhập) (*)', ['nguoi chu tri', 'chu tri', 'ten dang nhap nguoi chu tri', 'nguoi thuc hien']],
    ['collaborators', 'Người phối hợp (tên đăng nhập)', ['nguoi phoi hop', 'phoi hop']],
    ['followers', 'Người theo dõi (tên đăng nhập)', ['nguoi theo doi', 'theo doi']],
    ['start_date', 'Ngày bắt đầu', ['ngay bat dau', 'bat dau', 'tu ngay']],
    ['due_date', 'Hạn hoàn thành', ['han hoan thanh', 'han', 'han chot', 'ngay ket thuc', 'den ngay']],
    ['priority', 'Ưu tiên', ['uu tien', 'muc do uu tien', 'muc uu tien']],
    ['description', 'Mô tả', ['mo ta', 'mo ta yeu cau', 'yeu cau']],
    ['expected_output', 'Sản phẩm đầu ra', ['san pham dau ra', 'san pham']],
    ['section', 'Nhóm việc', ['nhom viec', 'giai doan']],
    ['estimated_hours', 'Thời lượng định mức (giờ)', ['thoi luong dinh muc', 'so gio', 'gio dinh muc', 'thoi luong']],
    ['labels', 'Nhãn', ['nhan']],
    ['is_urgent', 'Khẩn cấp', ['khan cap']],
    ['is_important', 'Quan trọng', ['quan trong']],
    ['checklist', 'Các bước thực hiện', ['cac buoc thuc hien', 'buoc thuc hien', 'checklist']],
    ['require_approval', 'Duyệt kết quả', ['duyet ket qua', 'can duyet']],
  ];
  const normHead = (s) => unaccent(String(s || '')).replace(/\([^)]*\)/g, ' ').replace(/[*:]/g, ' ').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  const YES = new Set(['x', 'co', 'có', '1', 'true', 'yes', 'dung', 'đúng']);
  const yes = (v) => YES.has(unaccent(String(v || '').trim()).toLowerCase()) || YES.has(String(v || '').trim().toLowerCase());
  const PRIO = { thap: 'low', low: 'low', 'binh thuong': 'normal', normal: 'normal', cao: 'high', high: 'high', khan: 'urgent', urgent: 'urgent', 'khan cap': 'urgent' };
  /** Ô ngày: số ngày Excel, dd/mm/yyyy [hh:mm], yyyy-mm-dd [hh:mm]. Trả { date, time } hoặc null; ném lỗi khi sai. */
  function parseDateCell(v) {
    const s = String(v ?? '').trim();
    if (!s) return null;
    let y; let m; let d; let hh = null; let mm = null;
    let x;
    if (/^\d+(\.\d+)?$/.test(s) && Number(s) > 20000 && Number(s) < 80000) {
      const ymd = excelSerialToYmd(Math.floor(Number(s)));
      [y, m, d] = ymd.split('-').map(Number);
      const frac = Number(s) - Math.floor(Number(s));
      if (frac > 0.0001) { const mins = Math.round(frac * 1440); hh = Math.floor(mins / 60); mm = mins % 60; }
    } else if ((x = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})(?:\s+(\d{1,2})[:h](\d{2}))?$/.exec(s))) {
      d = +x[1]; m = +x[2]; y = +x[3]; if (x[4]) { hh = +x[4]; mm = +x[5]; }
    } else if ((x = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::\d{2})?)?$/.exec(s))) {
      y = +x[1]; m = +x[2]; d = +x[3]; if (x[4]) { hh = +x[4]; mm = +x[5]; }
    } else throw new Error(`ngày "${s}" không đúng định dạng dd/mm/yyyy`);
    const dt = new Date(y, m - 1, d);
    if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d || y < 2000 || y > 2100) throw new Error(`ngày "${s}" không hợp lệ`);
    if (hh !== null && (hh > 23 || mm > 59)) throw new Error(`giờ "${s}" không hợp lệ`);
    const p = (n) => String(n).padStart(2, '0');
    return { date: `${y}-${p(m)}-${p(d)}`, time: hh !== null ? `${p(hh)}:${p(mm)}` : null };
  }
  /** Tách văn bản dán từ Excel (TSV, hỗ trợ ô có dấu ngoặc kép xuống dòng). */
  function parseTsv(text) {
    const rows = []; let row = []; let cell = ''; let q = false;
    const s = String(text || '').replace(/\r\n?/g, '\n');
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (q) {
        if (c === '"' && s[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c;
      } else if (c === '"' && cell === '') q = true;
      else if (c === '\t') { row.push(cell); cell = ''; } else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; } else cell += c;
    }
    if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
    return rows;
  }
  const splitList = (v) => String(v || '').split(/[,;\n]/).map((s) => s.trim()).filter(Boolean);

  /** Phân tích tệp/đoạn dán → danh sách dòng đã kiểm tra (chưa ghi). */
  function analyzeImport(user, body) {
    if (!rbac.can(user, 'tasks.create')) throw forbidden('Bạn không có quyền giao việc');
    const projectId = toInt(body.project_id) || null;
    const project = projectId ? svc.getProject(projectId) : null;
    if (projectId) {
      if (!project || !svc.canViewProject(user, project)) throw notFound('Không tìm thấy dự án');
      if (project.status !== 'active') throw badRequest('Dự án đã đóng');
    }
    let rows;
    if (body.xlsx_base64) {
      const buf = Buffer.from(String(body.xlsx_base64).replace(/^data:[^,]*,/, ''), 'base64');
      if (!buf.length) throw badRequest('Tệp trống');
      if (buf.length > 3 * 1024 * 1024) throw badRequest('Tệp quá lớn (tối đa 3 MB)');
      let sheets;
      try { sheets = readXlsx(buf); } catch (e) { throw badRequest('Không đọc được tệp Excel (.xlsx). Hãy lưu lại tệp dạng Excel Workbook (.xlsx).'); }
      const sheet = sheets.find((s) => s.rows.some((r0) => r0.some((c) => normHead(c) === 'ten cong viec'))) || sheets[0];
      rows = sheet ? sheet.rows : [];
    } else if (body.text) {
      rows = parseTsv(body.text);
    } else throw badRequest('Chưa chọn tệp hoặc dán dữ liệu');
    rows = rows.map((r0) => r0.map((c) => (c === null || c === undefined ? '' : String(c))));
    // Dòng tiêu đề: dòng đầu tiên có cột "Tên công việc"
    const hIdx = rows.findIndex((r0) => r0.some((c) => HEADERS[0][2].includes(normHead(c))));
    if (hIdx < 0) throw badRequest('Không tìm thấy dòng tiêu đề có cột "Tên công việc". Hãy dùng tệp mẫu.');
    const header = rows[hIdx];
    const fields = project ? ext.fieldsOf(project.id).filter((f) => f.type !== 'heading') : [];
    const columns = header.map((h, i) => {
      const n = normHead(h);
      if (!n) return { index: i, header: h, key: null };
      const known = HEADERS.find(([, , aliases]) => aliases.includes(n));
      if (known) return { index: i, header: h, key: known[0], label: known[1].replace(' (*)', '') };
      const f = fields.find((x) => normHead(x.name) === n);
      if (f) return { index: i, header: h, key: `cf:${f.id}`, label: f.name };
      return { index: i, header: h, key: null };
    });
    const colOf = (key) => columns.find((c) => c.key === key);
    if (!colOf('assignee')) throw badRequest('Thiếu cột "Người chủ trì (tên đăng nhập)"');
    const dataRows = rows.slice(hIdx + 1).map((r0, i) => ({ line: hIdx + i + 2, cells: r0 })).filter((x) => x.cells.some((c) => String(c).trim() !== ''));
    if (!dataRows.length) throw badRequest('Không có dòng dữ liệu nào');
    if (dataRows.length > 1000) throw badRequest('Mỗi lần nhập tối đa 1.000 dòng');
    const users = db.all(`SELECT id, username, full_name FROM users WHERE status = 'active' AND deleted_at IS NULL`);
    const byUsername = new Map(users.map((u) => [u.username.toLowerCase(), u]));
    const sections = project ? db.all('SELECT id, name FROM task_sections WHERE project_id = ?', project.id) : [];
    const labelByName = new Map(ext.labels().map((l) => [unaccent(l.name), l]));
    const titleLines = new Map();
    const out = dataRows.map(({ line, cells }) => {
      const get = (key) => { const c = colOf(key); return c ? String(cells[c.index] ?? '').trim() : ''; };
      const errors = []; const warnings = [];
      const data = { project_id: project ? project.id : null };
      data.title = get('title');
      if (!data.title) errors.push('Thiếu tên công việc');
      else if (data.title.length > 500) errors.push('Tên công việc quá 500 ký tự');
      const un = get('assignee').toLowerCase();
      const a = byUsername.get(un);
      if (!un) errors.push('Thiếu người chủ trì');
      else if (!a) errors.push(`Không có tài khoản đang hoạt động "${get('assignee')}"`);
      else data.assignee_id = a.id;
      for (const k of ['collaborators', 'followers']) {
        const list = [];
        for (const n of splitList(get(k))) { const u = byUsername.get(n.toLowerCase()); if (u) list.push(u.id); else errors.push(`Không có tài khoản "${n}" (${k === 'collaborators' ? 'phối hợp' : 'theo dõi'})`); }
        data[k] = list;
      }
      try {
        const s = parseDateCell(get('start_date')); if (s) data.start_date = s.date;
        const d = parseDateCell(get('due_date')); if (d) data.due_date = `${d.date} ${d.time || '17:00'}:00`;
      } catch (e) { errors.push(`Ngày: ${e.message}`); }
      if (data.start_date && data.due_date && data.due_date.slice(0, 10) < data.start_date) errors.push('Hạn hoàn thành trước ngày bắt đầu');
      const pr = get('priority');
      if (pr) { const k = PRIO[unaccent(pr)]; if (k) data.priority = k; else errors.push(`Mức ưu tiên "${pr}" không hợp lệ (Thấp, Bình thường, Cao, Khẩn)`); }
      data.description = get('description') || null;
      data.expected_output = get('expected_output') || null;
      if (data.expected_output && data.expected_output.length > 2000) errors.push('Sản phẩm đầu ra quá dài');
      const sec = get('section');
      if (sec) {
        if (!project) warnings.push('Bỏ qua nhóm việc vì không chọn dự án');
        else { const s = sections.find((x) => unaccent(x.name) === unaccent(sec)); if (s) data.section_id = s.id; else errors.push(`Dự án không có nhóm việc "${sec}"`); }
      }
      const h = get('estimated_hours');
      if (h) { const n = Number(h.replace(',', '.')); if (Number.isFinite(n) && n >= 0 && n <= 10000) data.estimated_hours = n; else errors.push(`Thời lượng định mức "${h}" không hợp lệ`); }
      const lb = [];
      for (const n of splitList(get('labels'))) { const l = labelByName.get(unaccent(n)); if (l) lb.push(l.id); else errors.push(`Chưa có nhãn "${n}"`); }
      data.labels = lb;
      data.is_urgent = yes(get('is_urgent')) ? 1 : 0;
      data.is_important = yes(get('is_important')) ? 1 : 0;
      const ra = get('require_approval');
      data.require_approval = ra && ['khong', 'no', '0'].includes(unaccent(ra)) ? 0 : 1;
      const checklist = String(get('checklist') || '').split(/\n|;/).map((s) => s.trim()).filter(Boolean).slice(0, 100);
      // Trường tùy chỉnh
      const cf = {};
      for (const c of columns.filter((x) => x.key && x.key.startsWith('cf:'))) {
        const f = fields.find((x) => x.id === Number(c.key.slice(3)));
        let v = String(cells[c.index] ?? '').trim();
        if (!v) continue;
        if (f.type === 'user') { const u = byUsername.get(v.toLowerCase()); if (!u) { errors.push(`Trường "${f.name}": không có tài khoản "${v}"`); continue; } v = u.id; }
        if (f.type === 'date' || f.type === 'datetime') { try { const pd = parseDateCell(v); v = f.type === 'date' ? pd.date : `${pd.date} ${pd.time || '00:00'}:00`; } catch (e) { errors.push(`Trường "${f.name}": ${e.message}`); continue; } }
        if (f.type === 'checkbox') v = yes(v) ? '1' : '0';
        if (f.type === 'file') { warnings.push(`Trường tệp "${f.name}" không nhập được từ Excel`); continue; }
        try { ext.normFieldValue(f, v); cf[f.id] = v; } catch (e) { errors.push(e.message); }
      }
      if (project && fields.length) {
        try { const pv = ext.prepareFieldValues(project.id, cf); if (pv.missing.length) errors.push(`Thiếu trường bắt buộc: ${pv.missing.join(', ')}`); } catch (e) { errors.push(e.message); }
      }
      data.fields = cf;
      try { ext.checkRequired(data, project ? project.id : null); } catch (e) { errors.push(e.message); }
      const parentRaw = get('parent');
      if (data.title) {
        const k = unaccent(data.title);
        if (!titleLines.has(k)) titleLines.set(k, []);
        titleLines.get(k).push(line);
      }
      return { line, data, checklist, parentRaw, errors, warnings };
    });
    // Việc cha: mã công việc có sẵn (CV-000123, #123) hoặc tên một dòng trong cùng tệp
    const byLine = new Map(out.map((x) => [x.line, x]));
    for (const x of out) {
      if (!x.parentRaw) continue;
      const code = ext.parseCode(x.parentRaw);
      if (code) {
        const p = svc.get(code);
        if (!p || !svc.canView(user, p)) { x.errors.push(`Không tìm thấy việc cha ${x.parentRaw}`); continue; }
        if (!svc.canWork(user, p)) { x.errors.push(`Bạn không có quyền thêm việc con cho ${x.parentRaw}`); continue; }
        if (['done', 'cancelled'].includes(p.status)) { x.errors.push(`Việc cha ${x.parentRaw} đã kết thúc`); continue; }
        if (project && p.project_id !== project.id) { x.errors.push(`Việc cha ${x.parentRaw} không thuộc dự án đang nhập`); continue; }
        x.parentId = p.id;
        continue;
      }
      const lines = (titleLines.get(unaccent(x.parentRaw)) || []).filter((l) => l !== x.line);
      if (!lines.length) x.errors.push(`Không tìm thấy việc cha "${x.parentRaw}" trong tệp (hoặc ghi mã ${ext.config().code_prefix}-000123)`);
      else if (lines.length > 1) x.errors.push(`Có ${lines.length} dòng cùng tên "${x.parentRaw}", không xác định được việc cha`);
      else x.parentLine = lines[0];
    }
    // Phát hiện vòng lặp việc cha và lan truyền lỗi xuống việc con
    for (const x of out) {
      const seen = new Set([x.line]); let cur = x;
      while (cur && cur.parentLine) {
        if (seen.has(cur.parentLine)) { x.errors.push('Việc cha tạo vòng lặp'); break; }
        seen.add(cur.parentLine); cur = byLine.get(cur.parentLine);
      }
    }
    let changed = true;
    while (changed) {
      changed = false;
      for (const x of out) {
        if (x.parentLine && byLine.get(x.parentLine).errors.length && !x.errors.some((e) => e.startsWith('Việc cha (dòng'))) {
          x.errors.push(`Việc cha (dòng ${x.parentLine}) có lỗi`); changed = true;
        }
      }
    }
    return { project, columns, rows: out };
  }
  const previewRow = (x) => ({
    line: x.line, title: x.data.title, assignee_id: x.data.assignee_id || null, start_date: x.data.start_date || null, due_date: x.data.due_date || null,
    priority: x.data.priority || 'normal', parent: x.parentRaw || '', parent_line: x.parentLine || null, checklist: x.checklist.length,
    errors: x.errors, warnings: x.warnings,
  });
  r.post('/import/preview', ah(async (req, res) => {
    const { columns, rows } = analyzeImport(req.user, req.body || {});
    res.json({
      total: rows.length, valid: rows.filter((x) => !x.errors.length).length, invalid: rows.filter((x) => x.errors.length).length,
      columns: columns.map((c) => ({ header: c.header, key: c.key, label: c.label || null })), rows: rows.map(previewRow),
    });
  }));
  r.post('/import', ah(async (req, res) => {
    const { project, rows } = analyzeImport(req.user, req.body || {});
    const valid = rows.filter((x) => !x.errors.length);
    if (!valid.length) throw badRequest('Không có dòng hợp lệ để nhập');
    if (rows.length !== valid.length && !(req.body && req.body.skip_errors)) throw badRequest(`Còn ${rows.length - valid.length} dòng lỗi. Hãy sửa tệp hoặc chọn chỉ nhập các dòng hợp lệ.`);
    // Thứ tự tạo: việc cha trước việc con
    const byLine = new Map(valid.map((x) => [x.line, x]));
    const order = []; const placed = new Set();
    const place = (x, depth = 0) => {
      if (placed.has(x.line) || depth > 50) return;
      if (x.parentLine && byLine.has(x.parentLine)) place(byLine.get(x.parentLine), depth + 1);
      placed.add(x.line); order.push(x);
    };
    valid.forEach((x) => place(x));
    const created = new Map();
    db.tx(() => {
      for (const x of order) {
        const data = { ...x.data };
        if (x.parentId) data.parent_id = x.parentId;
        if (x.parentLine) data.parent_id = created.get(x.parentLine);
        if (data.parent_id) delete data.section_id;
        const id = svc.create(req.user, data, { checklist: x.checklist, silent: true, enforceFields: !!data.project_id });
        svc.hist(id, req.user.id, 'import', `nhập từ Excel (dòng ${x.line})`);
        created.set(x.line, id);
      }
    });
    // Thông báo tổng hợp theo người chủ trì
    const per = new Map();
    for (const x of order) { if (!per.has(x.data.assignee_id)) per.set(x.data.assignee_id, 0); per.set(x.data.assignee_id, per.get(x.data.assignee_id) + 1); }
    for (const [uid, n] of per) {
      notify.send([uid], { type: 'task.assigned', title: `${req.user.full_name} giao cho bạn ${n} công việc${project ? ` trong dự án ${project.name}` : ''}`, link: project ? `/tasks/projects/${project.id}?view=list` : '/tasks?scope=mine', actorId: req.user.id });
    }
    if (project) ext.projHist(project.id, req.user.id, 'import', `nhập ${created.size} công việc từ Excel`);
    audit.log(req, 'task.import', 'task', null, `Nhập ${created.size} công việc từ Excel${project ? ` vào dự án ${project.name}` : ''}`, { project_id: project ? project.id : null, count: created.size, skipped: rows.length - valid.length });
    res.json({ created: created.size, skipped: rows.length - valid.length, ids: [...created.values()] });
  }));
  r.get('/import/template', (req, res) => {
    const pid = toInt(req.query.project_id);
    const p = pid ? svc.getProject(pid) : null;
    if (pid && (!p || !svc.canViewProject(req.user, p))) throw notFound('Không tìm thấy dự án');
    const fields = p ? ext.fieldsOf(p.id).filter((f) => !['heading', 'file'].includes(f.type)) : [];
    const heads = HEADERS.filter(([k]) => k !== 'section' || p).map(([, label]) => label);
    for (const f of fields) heads.push(`${f.name}${f.required ? ' (*)' : ''}`);
    const me = req.user.username;
    const ex1 = { 'Tên công việc (*)': 'Lập hồ sơ mời thầu gói thầu tư vấn', 'Việc cha': '', 'Người chủ trì (tên đăng nhập) (*)': me, 'Ngày bắt đầu': fmtD(today()), 'Hạn hoàn thành': fmtD(today()), 'Ưu tiên': 'Cao', 'Mô tả': 'Theo kế hoạch lựa chọn nhà thầu được duyệt', 'Thời lượng định mức (giờ)': 16, 'Khẩn cấp': '', 'Quan trọng': 'x', 'Các bước thực hiện': 'Dự thảo; Trình duyệt' };
    const ex2 = { 'Tên công việc (*)': 'Dự thảo tờ trình phê duyệt hồ sơ mời thầu', 'Việc cha': 'Lập hồ sơ mời thầu gói thầu tư vấn', 'Người chủ trì (tên đăng nhập) (*)': me, 'Hạn hoàn thành': fmtD(today()), 'Ưu tiên': 'Bình thường' };
    const cols = heads.map((h) => ({ label: h, value: (row) => row[h] ?? '', type: 'text', width: Math.max(14, Math.min(40, h.length + 4)) }));
    const guide = [
      ['Cột', 'Hướng dẫn'],
      ['Tên công việc (*)', 'Bắt buộc, tối đa 500 ký tự.'],
      ['Việc cha', `Để trống nếu là công việc chính. Việc con: ghi đúng tên một dòng khác trong tệp, hoặc mã công việc đã có (VD ${ext.codeOf(123)}).`],
      ['Người chủ trì (tên đăng nhập) (*)', 'Tên đăng nhập của người chủ trì (xem trang Người dùng).'],
      ['Người phối hợp, Người theo dõi', 'Nhiều tên đăng nhập cách nhau bằng dấu phẩy.'],
      ['Ngày bắt đầu, Hạn hoàn thành', 'Định dạng dd/mm/yyyy, có thể kèm giờ hh:mm. Hạn không ghi giờ được hiểu là 17:00.'],
      ['Ưu tiên', 'Thấp, Bình thường, Cao, Khẩn (để trống: Bình thường).'],
      ['Nhóm việc', 'Tên nhóm việc đã có trong dự án (chỉ khi nhập vào dự án).'],
      ['Thời lượng định mức (giờ)', 'Số giờ dự kiến để hoàn thành.'],
      ['Nhãn', 'Tên các nhãn đã có, cách nhau bằng dấu phẩy.'],
      ['Khẩn cấp, Quan trọng', 'Ghi x hoặc Có để đánh dấu.'],
      ['Các bước thực hiện', 'Các bước cách nhau bằng dấu chấm phẩy hoặc xuống dòng trong ô.'],
      ['Duyệt kết quả', 'Ghi Không nếu không cần người giao duyệt kết quả (mặc định: cần duyệt).'],
      ...fields.map((f) => [f.name, `Trường tùy chỉnh của dự án (${require('./ext-service').FIELD_TYPES[f.type]})${f.options.length ? `: ${f.options.join(', ')}` : ''}${f.type === 'user' ? ': ghi tên đăng nhập' : ''}${f.required ? '. Bắt buộc khi trường được hiển thị.' : ''}`]),
    ];
    const users = db.all(`SELECT u.username, u.full_name, d.name AS dept FROM users u LEFT JOIN departments d ON d.id = u.department_id
                          WHERE u.status = 'active' AND u.deleted_at IS NULL AND u.username <> 'admin' ORDER BY d.sort_order, u.sort_order, u.full_name`);
    sendXlsx(res, `mau-nhap-cong-viec${p ? `-du-an-${p.id}` : ''}.xlsx`, [
      { name: 'Công việc', columns: cols, rows: [ex1, ex2] },
      { name: 'Hướng dẫn', columns: [{ label: 'Cột', value: (x) => x[0], width: 34 }, { label: 'Hướng dẫn', value: (x) => x[1], width: 90 }], rows: guide.slice(1) },
      { name: 'Người dùng', columns: [{ label: 'Tên đăng nhập', key: 'username', type: 'text' }, { label: 'Họ và tên', key: 'full_name' }, { label: 'Phòng', key: 'dept' }], rows: users },
    ]);
  });

  // ================================================================ NHÂN VIÊN CỦA TÔI (quản lý trực tiếp)
  r.get('/team', (req, res) => {
    const nowStr = T();
    const week = now(new Date(Date.now() + 7 * 86400000));
    const month = today().slice(0, 7);
    const members = db.all(`SELECT u.id, u.full_name, u.title, u.department_id, d.name AS department_name,
        SUM(CASE WHEN t.status = 'todo' THEN 1 ELSE 0 END) AS todo,
        SUM(CASE WHEN t.status = 'doing' THEN 1 ELSE 0 END) AS doing,
        SUM(CASE WHEN t.status = 'review' THEN 1 ELSE 0 END) AS review,
        SUM(CASE WHEN t.status IN ('todo','doing') AND t.due_date < ? THEN 1 ELSE 0 END) AS overdue,
        SUM(CASE WHEN t.status IN ('todo','doing') AND t.due_date >= ? AND t.due_date <= ? THEN 1 ELSE 0 END) AS due_week,
        SUM(CASE WHEN t.status = 'done' AND substr(t.completed_at, 1, 7) = ? THEN 1 ELSE 0 END) AS done_month,
        SUM(CASE WHEN t.status IN ('todo','doing','review') THEN COALESCE(t.estimated_hours, 0) ELSE 0 END) AS open_hours
      FROM users u LEFT JOIN departments d ON d.id = u.department_id
      LEFT JOIN tasks t ON t.assignee_id = u.id AND t.deleted_at IS NULL
      WHERE u.manager_id = ? AND u.id <> ? AND u.deleted_at IS NULL AND u.status = 'active'
      GROUP BY u.id ORDER BY d.sort_order, u.sort_order, u.full_name`, nowStr, nowStr, week, month, req.user.id, req.user.id);
    res.json({ members: members.map((m) => ({ ...m, open: (m.todo || 0) + (m.doing || 0) + (m.review || 0) })) });
  });

  // ================================================================ MA TRẬN EISENHOWER
  r.get('/matrix', (req, res) => {
    const scope = ['mine', 'assigned', 'team', 'dept', 'involved', 'all'].includes(req.query.scope) ? req.query.scope : 'mine';
    if (scope === 'all' && !rbac.can(req.user, 'tasks.view_all')) throw forbidden('Bạn không có quyền xem toàn cơ quan');
    const q = { scope: scope === 'all' ? '' : scope, status: 'open', include_sub: '1', project_id: req.query.project_id, label_id: req.query.label_id };
    const { where, params } = listQuery(req.user, q);
    const nowStr = T();
    const rows = db.all(`${LIST_SQL(where)} ORDER BY COALESCE(t.due_date, '9999'), t.id DESC LIMIT 2000`, ...params).map((t) => decorate(t, nowStr));
    const quad = { do: [], plan: [], delegate: [], later: [] };
    for (const t of rows) {
      const k = t.is_urgent && t.is_important ? 'do' : t.is_important ? 'plan' : t.is_urgent ? 'delegate' : 'later';
      quad[k].push(t);
    }
    const counts = Object.fromEntries(Object.entries(quad).map(([k, v]) => [k, v.length]));
    for (const k of Object.keys(quad)) quad[k] = quad[k].slice(0, 100);
    res.json({ scope, counts, quadrants: quad, total: rows.length });
  });

  // ================================================================ BÁO CÁO THỜI LƯỢNG ĐỊNH MỨC
  r.get('/hours-report', (req, res) => {
    const from = /^\d{4}-\d{2}-\d{2}$/.test(req.query.from || '') ? req.query.from : `${today().slice(0, 7)}-01`;
    const to = /^\d{4}-\d{2}-\d{2}$/.test(req.query.to || '') ? req.query.to : (() => { const d = new Date(); const e = new Date(d.getFullYear(), d.getMonth() + 1, 0); return `${e.getFullYear()}-${String(e.getMonth() + 1).padStart(2, '0')}-${String(e.getDate()).padStart(2, '0')}`; })();
    if (to < from) throw badRequest('Khoảng ngày không hợp lệ');
    const canAll = rbac.can(req.user, 'tasks.report') || rbac.can(req.user, 'tasks.view_all');
    let deptIds = canAll ? null : req.user.managedDeptIds;
    if (req.query.department_id) {
      const d = toInt(req.query.department_id);
      if (!canAll && !deptIds.includes(d)) throw forbidden('Bạn không có quyền xem báo cáo phòng này');
      deptIds = [d];
    }
    const reports = ext.directReports(req.user.id);
    let userWhere = ''; let userParams = [];
    if (deptIds) {
      const parts = [];
      if (deptIds.length) { parts.push(`u.department_id IN (${deptIds.map(() => '?').join(',')})`); userParams.push(...deptIds); }
      if (!req.query.department_id) { parts.push('u.id = ?'); userParams.push(req.user.id); if (reports.length) { parts.push(`u.id IN (${reports.map(() => '?').join(',')})`); userParams.push(...reports); } }
      userWhere = `AND (${parts.join(' OR ') || '0'})`;
    }
    const users = db.all(`SELECT u.id, u.full_name, d.name AS department_name FROM users u LEFT JOIN departments d ON d.id = u.department_id
                          WHERE u.deleted_at IS NULL AND u.status = 'active' AND u.username <> 'admin' ${userWhere} ORDER BY d.sort_order, u.sort_order, u.full_name`, ...userParams);
    const cfg = ext.config();
    const hs = calendar.holidaySet();
    let wd = 0;
    for (let d = new Date(`${from}T00:00:00`); d <= new Date(`${to}T00:00:00`); d.setDate(d.getDate() + 1)) {
      const s = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      if (calendar.isWorkingDay(s, hs)) wd++;
    }
    const capacity = wd * cfg.hours_per_day;
    const nowStr = T();
    const rows = users.map((u) => {
      const ts = db.all(`SELECT status, estimated_hours, due_date FROM tasks WHERE deleted_at IS NULL AND assignee_id = ? AND status <> 'cancelled'
                         AND due_date IS NOT NULL AND substr(due_date, 1, 10) BETWEEN ? AND ?`, u.id, from, to);
      const sum = (f) => Math.round(ts.filter(f).reduce((a, t) => a + (Number(t.estimated_hours) || 0), 0) * 10) / 10;
      const total = sum(() => true);
      return {
        ...u, tasks: ts.length, with_estimate: ts.filter((t) => t.estimated_hours !== null && t.estimated_hours !== undefined).length,
        hours_total: total, hours_done: sum((t) => t.status === 'done'), hours_open: sum((t) => t.status !== 'done'),
        hours_overdue: sum((t) => ['todo', 'doing'].includes(t.status) && t.due_date < nowStr),
        load_pct: capacity ? Math.round((total / capacity) * 1000) / 10 : null,
      };
    });
    if (req.query.format === 'xlsx' || req.query.format === 'csv') {
      return sendCsv(res, `thoi-luong-dinh-muc-${from}-${to}.csv`, [
        { label: 'Họ và tên', key: 'full_name' }, { label: 'Phòng', key: 'department_name' }, { label: 'Số việc (hạn trong kỳ)', key: 'tasks' },
        { label: 'Số việc có định mức', key: 'with_estimate' }, { label: 'Tổng giờ định mức', key: 'hours_total' }, { label: 'Giờ đã hoàn thành', key: 'hours_done' },
        { label: 'Giờ chưa hoàn thành', key: 'hours_open' }, { label: 'Giờ quá hạn', key: 'hours_overdue' }, { label: 'Mức tải so với giờ làm việc (%)', key: 'load_pct' },
      ], rows);
    }
    res.json({ from, to, working_days: wd, hours_per_day: cfg.hours_per_day, capacity, rows });
  });

  // ================================================================ XUẤT GANTT RA EXCEL
  r.get('/export/gantt', (req, res) => {
    const q = { ...req.query, include_sub: '1' };
    if (req.query.project_id) {
      const p = svc.getProject(toInt(req.query.project_id));
      if (!p || !svc.canViewProject(req.user, p)) throw notFound('Không tìm thấy dự án');
    }
    const { where, params } = listQuery(req.user, q);
    const nowStr = T();
    const rows = db.all(`${LIST_SQL(where)} ORDER BY COALESCE(t.project_id, 0), COALESCE(t.parent_id, t.id), t.parent_id IS NOT NULL, COALESCE(t.start_date, substr(t.created_at, 1, 10)), t.id LIMIT 3000`, ...params).map((t) => decorate(t, nowStr));
    const deps = ext.depsForIds(rows.map((t) => t.id));
    const predText = new Map();
    for (const d of deps) {
      if (!predText.has(d.successor_id)) predText.set(d.successor_id, []);
      predText.get(d.successor_id).push(`${d.predecessor_code} (${d.type}${d.lag_days ? `${d.lag_days > 0 ? '+' : ''}${d.lag_days} ngày` : ''})`);
    }
    const parentCode = (t) => (t.parent_id ? ext.codeOf(t.parent_id) : '');
    const startOf = (t) => t.start_date || (t.created_at || '').slice(0, 10);
    const cols = [
      { label: 'Mã', key: 'code', type: 'text' }, { label: 'Công việc', value: (t) => (t.parent_id ? `    ${t.title}` : t.title), width: 50 },
      { label: 'Việc cha', value: parentCode, type: 'text' }, { label: 'Dự án', key: 'project_name' }, { label: 'Nhóm việc', key: 'section_name' },
      { label: 'Người chủ trì', key: 'assignee_name' },
      { label: 'Ngày bắt đầu', value: startOf, type: 'date' }, { label: 'Ngày kết thúc (hạn)', value: (t) => (t.due_date || '').slice(0, 10), type: 'date' },
      { label: 'Số ngày', value: (t) => (t.due_date ? ext.dayDiff(startOf(t), t.due_date) + 1 : '') },
      { label: 'Tiến độ (%)', value: (t) => (t.status === 'done' ? 100 : t.progress) }, { label: 'Trạng thái', value: (t) => (t.overdue ? 'Quá hạn' : STATUS_TEXT[t.status]) },
      { label: 'Phụ thuộc (công việc trước)', value: (t) => (predText.get(t.id) || []).join(', '), width: 36 },
      { label: 'Thời lượng định mức (giờ)', key: 'estimated_hours' },
    ];
    const sheets = [{ name: 'Gantt', columns: cols, rows }];
    const projectIds = [...new Set(rows.map((t) => t.project_id).filter(Boolean))];
    if (projectIds.length) {
      const ms = db.all(`SELECT m.*, p.name AS project_name FROM task_milestones m JOIN task_projects p ON p.id = m.project_id
                         WHERE m.deleted_at IS NULL AND m.project_id IN (${projectIds.map(() => '?').join(',')}) ORDER BY m.date`, ...projectIds);
      sheets.push({ name: 'Mốc dự án', columns: [{ label: 'Dự án', key: 'project_name' }, { label: 'Mốc', key: 'name' }, { label: 'Ngày', key: 'date', type: 'date' },
        { label: 'Trạng thái', value: (m) => ({ pending: 'Chưa đạt', done: 'Đã đạt', cancelled: 'Đã hủy' }[m.status] || m.status) }, { label: 'Ghi chú', key: 'description' }], rows: ms });
    }
    sendXlsx(res, `gantt-cong-viec-${today()}.xlsx`, sheets);
  });

  void PRIORITY;
}

module.exports = { extRoutes };
