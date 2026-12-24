'use strict';
/**
 * Route mở rộng của DỰ ÁN: tùy chọn kiểm soát, trường tùy chỉnh, Tổng quan, Hoạt động, Tài liệu (thư mục đơn giản),
 * Báo cáo tiến độ (tỷ trọng, % thực tế so với kế hoạch, SPI, độ lệch ngày, ngày dự kiến xong, theo thành viên, xuất Excel),
 * mẫu dự án và nhân bản dự án. Thảo luận dự án dùng bình luận chung (thực thể 'task_project', ctx.comments).
 */
const { ah, validate, badRequest, forbidden, notFound, toInt, now, today } = require('../../core/http');
const { buildXlsx } = require('../../lib/xlsx');
const { FIELD_TYPES, CHOICE_TYPES, STATUS_TEXT, parseJson } = require('./ext-service');

const fmtD = (s) => (s ? `${String(s).slice(8, 10)}/${String(s).slice(5, 7)}/${String(s).slice(0, 4)}` : '');
const pad = (n) => String(n).padStart(2, '0');
const ymdOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseYmd = (s) => { const [y, m, d] = String(s).slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d); };

function projectRoutes(r, ctx) {
  const { db, rbac, audit, notify, auth, calendar, files } = ctx;
  const svc = ctx.tasksService;
  const ext = ctx.tasksExt;
  const T = () => now();

  const loadProject = (req, { manage = false } = {}) => {
    const p = svc.getProject(toInt(req.params.id));
    if (!p || !svc.canViewProject(req.user, p)) throw notFound('Không tìm thấy dự án hoặc bạn không có quyền');
    if (manage && !svc.canManageProject(req.user, p)) throw forbidden('Chỉ quản lý dự án được thực hiện thao tác này');
    return p;
  };
  const isMember = (user, p) => svc.canManageProject(user, p) || !!svc.projectRole(p.id, user.id);

  // ================================================================ TÙY CHỌN KIỂM SOÁT CỦA DỰ ÁN
  const SETTINGS_LABEL = {
    dep_mode: 'xử lý khi sai thứ tự phụ thuộc', dep_auto_shift: 'tự dời ngày việc sau', lock_result: 'khóa sửa kết quả sau khi hoàn thành',
    require_due: 'bắt buộc nhập hạn', require_description: 'bắt buộc nhập mô tả', weight_mode: 'cách tính tỷ trọng tiến độ',
  };
  r.put('/projects/:id/settings', ah(async (req, res) => {
    const p = loadProject(req, { manage: true });
    const data = validate(req.body, {
      dep_mode: { type: 'enum', values: ['warn', 'block'] }, dep_auto_shift: { type: 'bool' }, lock_result: { type: 'bool' },
      require_due: { type: 'bool' }, require_description: { type: 'bool' }, weight_mode: { type: 'enum', values: ['equal', 'hours'] },
    }, { partial: true });
    const changed = Object.keys(data).filter((k) => data[k] !== null && data[k] !== p[k]);
    const upd = { updated_at: T() };
    for (const k of changed) upd[k] = data[k];
    db.update('task_projects', p.id, upd);
    if (changed.length) ext.projHist(p.id, req.user.id, 'settings', `cập nhật tùy chọn: ${changed.map((k) => SETTINGS_LABEL[k]).join(', ')}`);
    audit.log(req, 'task_project.settings', 'task_project', p.id, `Cập nhật tùy chọn dự án ${p.name}`, data);
    res.json({ ok: true });
  }));

  // ================================================================ TRƯỜNG TÙY CHỈNH
  r.get('/projects/:id/fields', (req, res) => {
    const p = loadProject(req);
    res.json(ext.fieldsOf(p.id));
  });
  const fieldSchema = {
    name: { type: 'string', required: true, max: 120, label: 'Tên trường' },
    type: { type: 'enum', values: Object.keys(FIELD_TYPES), required: true, label: 'Kiểu trường' },
    options: { type: 'array', label: 'Các lựa chọn' }, required: { type: 'bool' }, show_in_list: { type: 'bool' },
    cond_field_id: { type: 'int', label: 'Trường điều kiện' }, cond_values: { type: 'array', label: 'Giá trị điều kiện' },
    help: { type: 'string', max: 300 },
  };
  /** Kiểm tra cấu hình trường; trả đối tượng ghi CSDL. */
  function checkField(p, data, existing = null) {
    const type = data.type || (existing && existing.type);
    const out = {};
    if (data.name !== undefined) out.name = data.name;
    if (data.type !== undefined) out.type = data.type;
    let options = data.options !== undefined ? data.options : (existing ? existing.options : []);
    if (['select', 'multiselect'].includes(type)) {
      options = [...new Set((options || []).map((o) => String(o).trim()).filter(Boolean))];
      if (!options.length) throw badRequest('Trường kiểu chọn cần ít nhất một lựa chọn');
      if (options.length > 100) throw badRequest('Tối đa 100 lựa chọn');
      if (options.some((o) => o.length > 100)) throw badRequest('Mỗi lựa chọn tối đa 100 ký tự');
      out.options = JSON.stringify(options);
    } else if (data.options !== undefined || data.type !== undefined) out.options = null;
    if (data.required !== undefined) out.required = type === 'heading' ? 0 : data.required;
    if (data.show_in_list !== undefined) out.show_in_list = type === 'heading' ? 0 : data.show_in_list;
    if (data.help !== undefined) out.help = data.help || null;
    if (data.cond_field_id !== undefined) {
      if (!data.cond_field_id) { out.cond_field_id = null; out.cond_values = null; } else {
        const parent = db.get('SELECT * FROM task_fields WHERE id = ? AND project_id = ? AND deleted_at IS NULL', data.cond_field_id, p.id);
        if (!parent) throw badRequest('Trường điều kiện không thuộc dự án');
        if (!CHOICE_TYPES.includes(parent.type)) throw badRequest('Trường điều kiện phải là kiểu Chọn một, Chọn nhiều hoặc Ô đánh dấu');
        if (existing && parent.id === existing.id) throw badRequest('Trường không thể phụ thuộc vào chính nó');
        // Không tạo vòng lặp điều kiện
        if (existing) {
          let cur = parent; let guard = 0;
          while (cur && cur.cond_field_id && guard++ < 50) {
            if (cur.cond_field_id === existing.id) throw badRequest('Điều kiện hiển thị tạo thành vòng lặp');
            cur = db.get('SELECT * FROM task_fields WHERE id = ?', cur.cond_field_id);
          }
        }
        const allowed = parent.type === 'checkbox' ? ['1', '0'] : parseJson(parent.options, []);
        const vals = [...new Set((data.cond_values || []).map(String))];
        if (!vals.length) throw badRequest('Chọn ít nhất một giá trị điều kiện');
        if (vals.some((v) => !allowed.includes(v))) throw badRequest('Giá trị điều kiện không có trong danh sách lựa chọn của trường điều kiện');
        out.cond_field_id = parent.id; out.cond_values = JSON.stringify(vals);
      }
    }
    return out;
  }
  r.post('/projects/:id/fields', ah(async (req, res) => {
    const p = loadProject(req, { manage: true });
    const data = validate(req.body, fieldSchema);
    if (db.value('SELECT COUNT(*) FROM task_fields WHERE project_id = ? AND deleted_at IS NULL', p.id) >= 60) throw badRequest('Mỗi dự án tối đa 60 trường tùy chỉnh');
    const row = checkField(p, data);
    const max = db.value('SELECT COALESCE(MAX(sort_order), 0) FROM task_fields WHERE project_id = ?', p.id);
    const id = db.insert('task_fields', { project_id: p.id, required: 0, show_in_list: 0, ...row, sort_order: max + 1, created_by: req.user.id, created_at: T(), updated_at: T() });
    ext.projHist(p.id, req.user.id, 'field', `thêm trường "${data.name}" (${FIELD_TYPES[data.type]})`);
    audit.log(req, 'task_field.create', 'task_project', p.id, `Thêm trường tùy chỉnh "${data.name}" cho dự án ${p.name}`);
    res.json({ id });
  }));
  const loadField = (req) => {
    const f = db.get('SELECT * FROM task_fields WHERE id = ? AND deleted_at IS NULL', toInt(req.params.fid));
    if (!f) throw notFound('Không tìm thấy trường');
    const p = svc.getProject(f.project_id);
    if (!svc.canManageProject(req.user, p)) throw forbidden('Chỉ quản lý dự án được cấu hình trường');
    return { f: ext.fieldRow(f), p };
  };
  r.put('/fields/:fid', ah(async (req, res) => {
    const { f, p } = loadField(req);
    const data = validate(req.body, fieldSchema, { partial: true });
    if (data.name === '' || data.name === null) throw badRequest('Tên trường là bắt buộc');
    if (data.type && data.type !== f.type && db.value('SELECT COUNT(*) FROM task_field_values WHERE field_id = ?', f.id)) {
      throw badRequest('Trường đã có dữ liệu, không đổi được kiểu. Hãy tạo trường mới.');
    }
    const row = checkField(p, data, f);
    db.update('task_fields', f.id, { ...row, updated_at: T() });
    ext.projHist(p.id, req.user.id, 'field', `sửa trường "${f.name}"`);
    audit.log(req, 'task_field.update', 'task_project', p.id, `Sửa trường tùy chỉnh "${f.name}"`, data);
    res.json({ ok: true });
  }));
  r.delete('/fields/:fid', ah(async (req, res) => {
    const { f, p } = loadField(req);
    db.tx(() => {
      db.update('task_fields', f.id, { deleted_at: T() });
      db.run('UPDATE task_fields SET cond_field_id = NULL, cond_values = NULL WHERE cond_field_id = ?', f.id);
    });
    ext.projHist(p.id, req.user.id, 'field', `xóa trường "${f.name}"`);
    audit.log(req, 'task_field.delete', 'task_project', p.id, `Xóa trường tùy chỉnh "${f.name}"`);
    res.json({ ok: true });
  }));
  r.post('/projects/:id/fields/order', ah(async (req, res) => {
    const p = loadProject(req, { manage: true });
    const { ids } = validate(req.body, { ids: { type: 'array', of: 'int', required: true } });
    db.tx(() => ids.forEach((id, i) => db.run('UPDATE task_fields SET sort_order = ? WHERE id = ? AND project_id = ?', i + 1, id, p.id)));
    audit.log(req, 'task_field.order', 'task_project', p.id, 'Sắp xếp trường tùy chỉnh');
    res.json({ ok: true });
  }));

  // ================================================================ TỔNG QUAN
  r.get('/projects/:id/overview', (req, res) => {
    const p = loadProject(req);
    const nowStr = T(); const td = today();
    const week = now(new Date(Date.now() + 7 * 86400000));
    const all = db.all(`SELECT t.id, t.title, t.status, t.progress, t.due_date, t.start_date, t.assignee_id, t.parent_id, t.estimated_hours, t.completed_at, t.submitted_at
                        FROM tasks t WHERE t.project_id = ? AND t.deleted_at IS NULL`, p.id);
    const top = all.filter((t) => !t.parent_id && t.status !== 'cancelled');
    const isOver = (t) => ['todo', 'doing'].includes(t.status) && t.due_date && t.due_date < nowStr;
    const byStatus = {};
    for (const t of all.filter((x) => !x.parent_id)) byStatus[t.status] = (byStatus[t.status] || 0) + 1;
    const pct = top.length ? Math.round(top.reduce((a, t) => a + (t.status === 'done' ? 100 : t.progress || 0), 0) / top.length) : 0;
    const members = new Map();
    for (const t of all.filter((x) => x.status !== 'cancelled')) {
      if (!members.has(t.assignee_id)) members.set(t.assignee_id, { user_id: t.assignee_id, total: 0, done: 0, open: 0, overdue: 0, review: 0, progress_sum: 0 });
      const m = members.get(t.assignee_id);
      m.total++; m.progress_sum += t.status === 'done' ? 100 : (t.progress || 0);
      if (t.status === 'done') m.done++; else m.open++;
      if (t.status === 'review') m.review++;
      if (isOver(t)) m.overdue++;
    }
    const memberRows = [...members.values()].map((m) => ({ ...m, full_name: svc.nameOf(m.user_id), progress: m.total ? Math.round(m.progress_sum / m.total) : 0 }))
      .sort((a, b) => b.open - a.open || a.full_name.localeCompare(b.full_name, 'vi'));
    const ms = db.all(`SELECT * FROM task_milestones WHERE project_id = ? AND deleted_at IS NULL ORDER BY date, id`, p.id);
    const code = (t) => ({ ...t, code: ext.codeOf(t.id), overdue: isOver(t) });
    res.json({
      total: all.filter((t) => !t.parent_id).length, subtasks: all.filter((t) => t.parent_id).length, by_status: byStatus, progress: pct,
      overdue: all.filter(isOver).length, review: all.filter((t) => t.status === 'review').length,
      due_week: all.filter((t) => ['todo', 'doing'].includes(t.status) && t.due_date && t.due_date >= nowStr && t.due_date <= week).length,
      done_late: all.filter((t) => t.status === 'done' && t.due_date && (t.submitted_at || t.completed_at || '') > t.due_date).length,
      members: memberRows,
      milestones_upcoming: ms.filter((m) => m.status === 'pending').slice(0, 6).map((m) => ({ ...m, overdue: m.date < td })),
      milestones: { total: ms.length, done: ms.filter((m) => m.status === 'done').length, late: ms.filter((m) => m.status === 'pending' && m.date < td).length },
      overdue_tasks: all.filter(isOver).sort((a, b) => a.due_date.localeCompare(b.due_date)).slice(0, 10).map(code),
      due_soon: all.filter((t) => ['todo', 'doing'].includes(t.status) && t.due_date && t.due_date >= nowStr && t.due_date <= week)
        .sort((a, b) => a.due_date.localeCompare(b.due_date)).slice(0, 10).map(code),
      deps: db.value('SELECT COUNT(*) FROM task_dependencies WHERE project_id = ?', p.id),
      docs: db.value(`SELECT COUNT(*) FROM files WHERE entity = 'task_project' AND entity_id = ? AND deleted_at IS NULL`, p.id),
      comments: ctx.comments.count('task_project', p.id),
    });
  });

  // ================================================================ HOẠT ĐỘNG (lịch sử công việc + dự án + thảo luận)
  r.get('/projects/:id/activity', (req, res) => {
    const p = loadProject(req);
    const limit = Math.min(200, toInt(req.query.limit) || 50);
    const before = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(req.query.before || '') ? req.query.before : '9999';
    const uid = toInt(req.query.user_id);
    const kinds = ['task', 'project', 'comment'].includes(req.query.kind) ? [req.query.kind] : ['task', 'project', 'comment'];
    const parts = []; const params = [];
    if (kinds.includes('task')) {
      parts.push(`SELECT 'task' AS kind, h.id, h.task_id, t.title AS task_title, h.user_id, h.action, h.text, h.created_at FROM task_history h
                  JOIN tasks t ON t.id = h.task_id WHERE t.project_id = ? AND t.deleted_at IS NULL AND h.created_at < ?${uid ? ' AND h.user_id = ?' : ''}`);
      params.push(p.id, before, ...(uid ? [uid] : []));
    }
    if (kinds.includes('project')) {
      parts.push(`SELECT 'project' AS kind, ph.id, NULL, NULL, ph.user_id, ph.action, ph.text, ph.created_at FROM task_project_history ph
                  WHERE ph.project_id = ? AND ph.created_at < ?${uid ? ' AND ph.user_id = ?' : ''}`);
      params.push(p.id, before, ...(uid ? [uid] : []));
    }
    if (kinds.includes('comment')) {
      parts.push(`SELECT 'comment' AS kind, c.id, NULL, NULL, c.user_id, 'comment', substr(c.body, 1, 300), c.created_at FROM comments c
                  WHERE c.entity = 'task_project' AND c.entity_id = ? AND c.deleted_at IS NULL AND c.created_at < ?${uid ? ' AND c.user_id = ?' : ''}`);
      params.push(p.id, before, ...(uid ? [uid] : []));
    }
    const rows = db.all(`SELECT x.*, u.full_name AS user_name FROM (${parts.join(' UNION ALL ')}) x LEFT JOIN users u ON u.id = x.user_id
                         ORDER BY x.created_at DESC, x.id DESC LIMIT ${limit + 1}`, ...params);
    const more = rows.length > limit;
    res.json({ items: rows.slice(0, limit).map((x) => ({ ...x, task_code: x.task_id ? ext.codeOf(x.task_id) : null })), more, next_before: more ? rows[limit - 1].created_at : null });
  });

  // ================================================================ TÀI LIỆU DỰ ÁN (thư mục đơn giản)
  r.get('/projects/:id/docs', (req, res) => {
    const p = loadProject(req);
    const folders = db.all(`SELECT f.*, u.full_name AS created_by_name,
        (SELECT COUNT(*) FROM task_project_docs d JOIN files fl ON fl.id = d.file_id AND fl.deleted_at IS NULL WHERE d.folder_id = f.id) AS file_count
      FROM task_project_folders f LEFT JOIN users u ON u.id = f.created_by WHERE f.project_id = ? AND f.deleted_at IS NULL ORDER BY f.name COLLATE NOCASE`, p.id);
    const docs = db.all(`SELECT fl.id, fl.original_name, fl.mime, fl.size, fl.created_at, fl.uploaded_by, u.full_name AS uploaded_by_name, d.folder_id
      FROM files fl LEFT JOIN task_project_docs d ON d.file_id = fl.id LEFT JOIN users u ON u.id = fl.uploaded_by
      WHERE fl.entity = 'task_project' AND fl.entity_id = ? AND fl.deleted_at IS NULL ORDER BY fl.id DESC`, p.id);
    // Tệp đính kèm của các công việc trong dự án (chỉ xem, quản lý tại từng công việc)
    const taskFiles = db.all(`SELECT fl.id, fl.original_name, fl.mime, fl.size, fl.created_at, fl.uploaded_by, u.full_name AS uploaded_by_name, t.id AS task_id, t.title AS task_title
      FROM files fl JOIN tasks t ON t.id = fl.entity_id AND t.deleted_at IS NULL LEFT JOIN users u ON u.id = fl.uploaded_by
      WHERE fl.entity IN ('task', 'task_cf') AND t.project_id = ? AND fl.deleted_at IS NULL ORDER BY fl.id DESC LIMIT 500`, p.id)
      .map((f) => ({ ...f, task_code: ext.codeOf(f.task_id) }));
    const manage = svc.canManageProject(req.user, p);
    res.json({
      folders, files: docs.map((f) => ({ ...f, can_delete: manage || f.uploaded_by === req.user.id })), task_files: taskFiles,
      can_upload: p.status === 'active' && isMember(req.user, p), can_manage: manage,
    });
  });
  r.post('/projects/:id/folders', ah(async (req, res) => {
    const p = loadProject(req);
    if (!isMember(req.user, p) || p.status !== 'active') throw forbidden('Chỉ thành viên dự án đang thực hiện được tạo thư mục');
    const data = validate(req.body, { name: { type: 'string', required: true, max: 120, label: 'Tên thư mục' }, parent_id: { type: 'int' } });
    if (data.parent_id && !db.get('SELECT 1 FROM task_project_folders WHERE id = ? AND project_id = ? AND deleted_at IS NULL', data.parent_id, p.id)) throw badRequest('Thư mục cha không hợp lệ');
    if (db.get('SELECT 1 FROM task_project_folders WHERE project_id = ? AND deleted_at IS NULL AND lower(name) = lower(?) AND COALESCE(parent_id, 0) = ?', p.id, data.name, data.parent_id || 0)) throw badRequest('Đã có thư mục cùng tên');
    const id = db.insert('task_project_folders', { project_id: p.id, name: data.name, parent_id: data.parent_id || null, created_by: req.user.id, created_at: T(), updated_at: T() });
    ext.projHist(p.id, req.user.id, 'folder', `tạo thư mục tài liệu "${data.name}"`);
    audit.log(req, 'task_project.folder.create', 'task_project', p.id, `Tạo thư mục "${data.name}"`);
    res.json({ id });
  }));
  const loadFolder = (req) => {
    const f = db.get('SELECT * FROM task_project_folders WHERE id = ? AND deleted_at IS NULL', toInt(req.params.fid));
    if (!f) throw notFound('Không tìm thấy thư mục');
    const p = svc.getProject(f.project_id);
    if (!p || !(svc.canManageProject(req.user, p) || f.created_by === req.user.id)) throw forbidden('Chỉ quản lý dự án hoặc người tạo được sửa thư mục');
    return { f, p };
  };
  r.put('/folders/:fid', ah(async (req, res) => {
    const { f, p } = loadFolder(req);
    const { name } = validate(req.body, { name: { type: 'string', required: true, max: 120, label: 'Tên thư mục' } });
    db.update('task_project_folders', f.id, { name, updated_at: T() });
    ext.projHist(p.id, req.user.id, 'folder', `đổi tên thư mục "${f.name}" thành "${name}"`);
    audit.log(req, 'task_project.folder.update', 'task_project', p.id, `Đổi tên thư mục "${f.name}"`);
    res.json({ ok: true });
  }));
  r.delete('/folders/:fid', ah(async (req, res) => {
    const { f, p } = loadFolder(req);
    const n = db.value(`SELECT COUNT(*) FROM task_project_docs d JOIN files fl ON fl.id = d.file_id AND fl.deleted_at IS NULL WHERE d.folder_id = ?`, f.id)
      + db.value('SELECT COUNT(*) FROM task_project_folders WHERE parent_id = ? AND deleted_at IS NULL', f.id);
    if (n) throw badRequest('Thư mục còn tệp hoặc thư mục con. Hãy chuyển hoặc xóa trước.');
    db.update('task_project_folders', f.id, { deleted_at: T() });
    ext.projHist(p.id, req.user.id, 'folder', `xóa thư mục "${f.name}"`);
    audit.log(req, 'task_project.folder.delete', 'task_project', p.id, `Xóa thư mục "${f.name}"`);
    res.json({ ok: true });
  }));
  /** Gắn tệp vừa tải lên (chưa gắn) vào tài liệu dự án, kèm thư mục. */
  r.post('/projects/:id/docs', ah(async (req, res) => {
    const p = loadProject(req);
    if (!isMember(req.user, p) || p.status !== 'active') throw forbidden('Chỉ thành viên dự án đang thực hiện được tải tài liệu');
    const data = validate(req.body, { file_ids: { type: 'array', of: 'int', required: true, label: 'Tệp' }, folder_id: { type: 'int' } });
    if (data.folder_id && !db.get('SELECT 1 FROM task_project_folders WHERE id = ? AND project_id = ? AND deleted_at IS NULL', data.folder_id, p.id)) throw badRequest('Thư mục không hợp lệ');
    const n = db.tx(() => {
      const c = files.attach(req.user, data.file_ids, 'task_project', p.id);
      for (const id of data.file_ids) {
        if (db.get(`SELECT 1 FROM files WHERE id = ? AND entity = 'task_project' AND entity_id = ? AND uploaded_by = ?`, id, p.id, req.user.id)) {
          db.run('INSERT OR REPLACE INTO task_project_docs (file_id, project_id, folder_id, created_by, created_at) VALUES (?, ?, ?, ?, ?)', id, p.id, data.folder_id || null, req.user.id, T());
        }
      }
      return c;
    });
    if (!n) throw badRequest('Không có tệp hợp lệ (tệp phải do bạn vừa tải lên)');
    ext.projHist(p.id, req.user.id, 'doc', `tải lên ${n} tài liệu`);
    audit.log(req, 'task_project.doc.upload', 'task_project', p.id, `Tải lên ${n} tài liệu dự án`);
    res.json({ ok: true, count: n });
  }));
  r.put('/projects/:id/docs/:fileId', ah(async (req, res) => {
    const p = loadProject(req);
    const f = db.get(`SELECT * FROM files WHERE id = ? AND entity = 'task_project' AND entity_id = ? AND deleted_at IS NULL`, toInt(req.params.fileId), p.id);
    if (!f) throw notFound('Không tìm thấy tệp');
    if (!(svc.canManageProject(req.user, p) || f.uploaded_by === req.user.id)) throw forbidden('Chỉ quản lý dự án hoặc người tải lên được chuyển thư mục');
    const { folder_id } = validate(req.body, { folder_id: { type: 'int' } });
    if (folder_id && !db.get('SELECT 1 FROM task_project_folders WHERE id = ? AND project_id = ? AND deleted_at IS NULL', folder_id, p.id)) throw badRequest('Thư mục không hợp lệ');
    db.run('INSERT OR REPLACE INTO task_project_docs (file_id, project_id, folder_id, created_by, created_at) VALUES (?, ?, ?, ?, ?)', f.id, p.id, folder_id || null, req.user.id, T());
    audit.log(req, 'task_project.doc.move', 'task_project', p.id, `Chuyển thư mục tài liệu ${f.original_name}`);
    res.json({ ok: true });
  }));

  // ================================================================ BÁO CÁO TIẾN ĐỘ
  /**
   * Tỷ trọng: 'equal' (mỗi việc như nhau) hoặc 'hours' (theo thời lượng định mức; việc chưa có định mức lấy bình quân các việc có định mức).
   * % kế hoạch đến ngày xét = số ngày làm việc đã qua / tổng số ngày làm việc từ ngày bắt đầu đến hạn (0% trước ngày bắt đầu, 100% từ hạn).
   * SPI = Σ(tỷ trọng × % thực tế) / Σ(tỷ trọng × % kế hoạch), chỉ tính việc có hạn.
   * Ngày dự kiến xong = ngày bắt đầu kế hoạch + thời lượng kế hoạch / SPI; độ lệch ngày = ngày dự kiến xong − ngày kết thúc kế hoạch.
   */
  function progressReport(p, asOf) {
    const tasks = db.all(`SELECT t.*, u.full_name AS assignee_name, s.name AS section_name FROM tasks t LEFT JOIN users u ON u.id = t.assignee_id
                          LEFT JOIN task_sections s ON s.id = t.section_id
                          WHERE t.project_id = ? AND t.deleted_at IS NULL AND t.parent_id IS NULL AND t.status <> 'cancelled'
                          ORDER BY COALESCE(t.start_date, substr(t.created_at, 1, 10)), t.id`, p.id);
    const hs = calendar.holidaySet();
    const wdays = (a, b) => {
      if (!a || !b || b < a) return 0;
      let n = 0;
      for (let d = parseYmd(a); ymdOf(d) <= b; d.setDate(d.getDate() + 1)) if (calendar.isWorkingDay(ymdOf(d), hs)) n++;
      return n;
    };
    const plannedPct = (s, d) => {
      if (asOf < s) return 0;
      if (asOf >= d) return 100;
      const tot = wdays(s, d); const done = wdays(s, asOf);
      if (tot <= 0) { const td = ext.dayDiff(s, d) + 1; return td > 0 ? Math.min(100, ((ext.dayDiff(s, asOf) + 1) / td) * 100) : 100; }
      return Math.min(100, (done / tot) * 100);
    };
    const mode = p.weight_mode === 'hours' ? 'hours' : 'equal';
    const est = tasks.map((t) => Number(t.estimated_hours) || 0).filter((x) => x > 0);
    const avg = est.length ? est.reduce((a, b) => a + b, 0) / est.length : 1;
    const useHours = mode === 'hours' && est.length > 0;
    const rows = tasks.map((t) => {
      const start = t.start_date || (t.created_at || '').slice(0, 10);
      const due = t.due_date ? t.due_date.slice(0, 10) : null;
      const actual = t.status === 'done' ? 100 : (t.progress || 0);
      const planned = due ? plannedPct(start, due < start ? start : due) : null;
      const doneAt = t.status === 'done' ? (t.submitted_at || t.completed_at || '').slice(0, 10) : null;
      let late = null;
      if (due) {
        if (doneAt) late = Math.max(0, ext.dayDiff(due, doneAt));
        else late = asOf > due ? ext.dayDiff(due, asOf) : 0;
      }
      const w = useHours ? (Number(t.estimated_hours) > 0 ? Number(t.estimated_hours) : avg) : 1;
      return {
        id: t.id, code: ext.codeOf(t.id), title: t.title, assignee_id: t.assignee_id, assignee_name: t.assignee_name, section_name: t.section_name,
        status: t.status, start_date: start, due_date: due, done_at: doneAt, estimated_hours: t.estimated_hours, weight: w,
        weight_estimated: useHours && !(Number(t.estimated_hours) > 0), actual, planned: planned === null ? null : Math.round(planned * 10) / 10, late_days: late,
      };
    });
    function summarize(list) {
      const W = list.reduce((a, x) => a + x.weight, 0);
      const dated = list.filter((x) => x.planned !== null);
      const Wd = dated.reduce((a, x) => a + x.weight, 0);
      const ev = dated.reduce((a, x) => a + x.weight * x.actual, 0);
      const pv = dated.reduce((a, x) => a + x.weight * x.planned, 0);
      const actualPct = W ? list.reduce((a, x) => a + x.weight * x.actual, 0) / W : 0;
      const plannedPctV = Wd ? pv / Wd : null;
      const spi = pv > 0 ? ev / pv : null;
      const starts = list.map((x) => x.start_date).filter(Boolean).sort();
      const dues = dated.map((x) => x.due_date).sort();
      return {
        count: list.length, weight: Math.round(W * 10) / 10, actual_pct: Math.round(actualPct * 10) / 10,
        actual_pct_dated: Wd ? Math.round((ev / Wd) * 10) / 10 : null, planned_pct: plannedPctV === null ? null : Math.round(plannedPctV * 10) / 10,
        spi: spi === null ? null : Math.round(spi * 100) / 100,
        done: list.filter((x) => x.status === 'done').length, overdue: list.filter((x) => x.status !== 'done' && x.late_days > 0).length,
        late_days_total: list.reduce((a, x) => a + (x.late_days || 0), 0),
        planned_start: starts[0] || null, planned_end: dues[dues.length - 1] || null, undated: list.length - dated.length,
      };
    }
    const sum = summarize(rows);
    const plannedStart = p.start_date || sum.planned_start;
    const plannedEnd = p.end_date && (!sum.planned_end || p.end_date >= sum.planned_end) ? p.end_date : sum.planned_end;
    let forecast = null;
    if (rows.length && rows.every((x) => x.status === 'done')) forecast = rows.map((x) => x.done_at).filter(Boolean).sort().pop() || null;
    else if (sum.spi && sum.spi > 0 && plannedStart && plannedEnd) {
      const pd = ext.dayDiff(plannedStart, plannedEnd) + 1;
      const dur = Math.ceil(pd / sum.spi);
      forecast = ext.shiftDate(plannedStart, Math.max(0, dur - 1));
      if (forecast < asOf) forecast = asOf;
    }
    const cfg = ext.config();
    const byMember = new Map();
    for (const x of rows) { if (!byMember.has(x.assignee_id)) byMember.set(x.assignee_id, []); byMember.get(x.assignee_id).push(x); }
    const members = [...byMember.entries()].map(([uid, list]) => ({ user_id: uid, full_name: list[0].assignee_name || svc.nameOf(uid), ...summarize(list) }))
      .sort((a, b) => (a.spi ?? 9) - (b.spi ?? 9) || a.full_name.localeCompare(b.full_name, 'vi'));
    return {
      project: { id: p.id, name: p.name, start_date: p.start_date, end_date: p.end_date, weight_mode: mode },
      as_of: asOf, weight_mode: useHours ? 'hours' : 'equal', weight_note: mode === 'hours' && !useHours ? 'Chưa có việc nào nhập thời lượng định mức nên tính tỷ trọng bằng nhau' : null,
      spi_warn: cfg.spi_warn,
      summary: { ...sum, planned_start: plannedStart, planned_end: plannedEnd, forecast_end: forecast, deviation_days: forecast && plannedEnd ? ext.dayDiff(plannedEnd, forecast) : null },
      members, tasks: rows,
    };
  }
  r.get('/projects/:id/progress', (req, res) => {
    const p = loadProject(req);
    const asOf = /^\d{4}-\d{2}-\d{2}$/.test(req.query.as_of || '') ? req.query.as_of : today();
    const rep = progressReport(p, asOf);
    if (req.query.format === 'xlsx') {
      const s = rep.summary;
      const spiText = (v) => (v === null || v === undefined ? '' : v >= 1 ? 'Đạt hoặc vượt kế hoạch' : v >= rep.spi_warn ? 'Chậm nhẹ' : 'Chậm tiến độ');
      const summaryRows = [
        ['Dự án', p.name], ['Ngày xét', fmtD(asOf)], ['Cách tính tỷ trọng', rep.weight_mode === 'hours' ? 'Theo thời lượng định mức (giờ)' : 'Bằng nhau'],
        ['Số công việc', s.count], ['Đã hoàn thành', s.done], ['Quá hạn chưa xong', s.overdue],
        ['% thực tế', s.actual_pct], ['% kế hoạch đến ngày xét', s.planned_pct ?? ''], ['Chỉ số tiến độ SPI', s.spi ?? ''], ['Đánh giá', spiText(s.spi)],
        ['Bắt đầu kế hoạch', fmtD(s.planned_start)], ['Kết thúc kế hoạch', fmtD(s.planned_end)], ['Ngày dự kiến hoàn thành', fmtD(s.forecast_end)],
        ['Độ lệch (ngày, dương là chậm)', s.deviation_days ?? ''], ['Việc không có hạn (không tính SPI)', s.undated],
      ];
      const buf = buildXlsx([
        { name: 'Tổng hợp', columns: [{ label: 'Chỉ tiêu', value: (x) => x[0], width: 36 }, { label: 'Giá trị', value: (x) => x[1], width: 40 }], rows: summaryRows },
        { name: 'Theo thành viên', columns: [
          { label: 'Thành viên', key: 'full_name' }, { label: 'Số việc', key: 'count' }, { label: 'Tỷ trọng', key: 'weight' }, { label: 'Hoàn thành', key: 'done' },
          { label: 'Quá hạn', key: 'overdue' }, { label: '% thực tế', key: 'actual_pct' }, { label: '% kế hoạch', key: 'planned_pct' }, { label: 'SPI', key: 'spi' },
          { label: 'Đánh giá', value: (m) => spiText(m.spi) }, { label: 'Tổng số ngày trễ', key: 'late_days_total' },
        ], rows: rep.members },
        { name: 'Chi tiết công việc', columns: [
          { label: 'Mã', key: 'code', type: 'text' }, { label: 'Công việc', key: 'title', width: 50 }, { label: 'Nhóm việc', key: 'section_name' },
          { label: 'Người chủ trì', key: 'assignee_name' }, { label: 'Trạng thái', value: (t) => STATUS_TEXT[t.status] },
          { label: 'Bắt đầu', key: 'start_date', type: 'date' }, { label: 'Hạn', key: 'due_date', type: 'date' }, { label: 'Hoàn thành', key: 'done_at', type: 'date' },
          { label: 'Định mức (giờ)', key: 'estimated_hours' }, { label: 'Tỷ trọng', value: (t) => Math.round(t.weight * 100) / 100 },
          { label: '% thực tế', key: 'actual' }, { label: '% kế hoạch', key: 'planned' }, { label: 'Số ngày trễ', key: 'late_days' },
        ], rows: rep.tasks },
      ]);
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(`bao-cao-tien-do-du-an-${p.id}-${asOf}.xlsx`)}`);
      return res.send(buf);
    }
    res.json(rep);
  });

  // ================================================================ MẪU DỰ ÁN, NHÂN BẢN DỰ ÁN
  /** Chụp cấu trúc dự án (ngày tính theo số ngày lệch so với ngày gốc). */
  function snapshot(p, { includePeople = true } = {}) {
    const tasks = db.all(`SELECT * FROM tasks WHERE project_id = ? AND deleted_at IS NULL AND status <> 'cancelled' ORDER BY parent_id IS NOT NULL, id`, p.id);
    const ms = db.all('SELECT * FROM task_milestones WHERE project_id = ? AND deleted_at IS NULL ORDER BY date', p.id);
    const starts = tasks.map((t) => t.start_date || (t.created_at || '').slice(0, 10)).filter(Boolean).sort();
    const base = p.start_date || starts[0] || (ms[0] && ms[0].date) || today();
    const off = (d) => (d ? ext.dayDiff(base, String(d).slice(0, 10)) : null);
    const fields = ext.fieldsOf(p.id);
    const fv = ext.valuesFor(tasks.map((t) => t.id), fields);
    const ids = new Set(tasks.map((t) => t.id));
    const taskData = tasks.filter((t) => !t.parent_id || ids.has(t.parent_id)).map((t) => {
      const vals = {};
      for (const f of fields) {
        if (['file', 'heading'].includes(f.type)) continue;
        const raw = db.value('SELECT value FROM task_field_values WHERE task_id = ? AND field_id = ?', t.id, f.id);
        if (raw !== undefined && raw !== null && (includePeople || f.type !== 'user')) vals[f.id] = raw;
      }
      void fv;
      return {
        key: t.id, parent_key: t.parent_id || null, section_key: t.section_id || null, title: t.title, description: t.description, expected_output: t.expected_output,
        priority: t.priority, start_offset: off(t.start_date || (t.created_at || '').slice(0, 10)), due_offset: off(t.due_date), due_time: t.due_date ? t.due_date.slice(11, 19) : null,
        assignee_id: includePeople ? t.assignee_id : null, collaborators: includePeople ? svc.participantIds(t.id, 'collaborator') : [],
        followers: includePeople ? svc.participantIds(t.id, 'follower') : [], require_approval: t.require_approval, estimated_hours: t.estimated_hours,
        is_urgent: t.is_urgent, is_important: t.is_important, labels: ext.labelIdsOf(t.id),
        checklist: db.all('SELECT content FROM task_checklist WHERE task_id = ? ORDER BY sort_order, id', t.id).map((c) => c.content), fields: vals,
      };
    });
    const ends = [...tasks.map((t) => t.due_date).filter(Boolean).map((d) => d.slice(0, 10)), ...ms.map((m) => m.date), p.end_date].filter(Boolean).sort();
    return {
      version: 1,
      project: {
        description: p.description, visibility: p.visibility, color: p.color, department_id: p.department_id,
        dep_mode: p.dep_mode, dep_auto_shift: p.dep_auto_shift, lock_result: p.lock_result, require_due: p.require_due, require_description: p.require_description,
        weight_mode: p.weight_mode, end_offset: p.end_date ? off(p.end_date) : null,
      },
      duration_days: ends.length ? ext.dayDiff(base, ends[ends.length - 1]) + 1 : null,
      sections: db.all('SELECT id, name FROM task_sections WHERE project_id = ? ORDER BY sort_order, id', p.id).map((s) => ({ key: s.id, name: s.name })),
      milestones: ms.map((m) => ({ name: m.name, offset: off(m.date), description: m.description })),
      fields: fields.map((f) => ({ key: f.id, name: f.name, type: f.type, options: f.options, required: f.required, show_in_list: f.show_in_list, cond_key: f.cond_field_id || null, cond_values: f.cond_values, help: f.help })),
      tasks: taskData,
      deps: db.all('SELECT * FROM task_dependencies WHERE project_id = ?', p.id).filter((d) => ids.has(d.predecessor_id) && ids.has(d.successor_id))
        .map((d) => ({ pred_key: d.predecessor_id, succ_key: d.successor_id, type: d.type, lag_days: d.lag_days })),
      members: includePeople ? db.all('SELECT user_id, role FROM task_project_members WHERE project_id = ?', p.id) : [],
    };
  }
  /** Tạo dự án mới từ bản chụp; ngày = ngày bắt đầu mới + số ngày lệch. copyMembers=false → mọi việc giao cho người tạo. */
  function instantiate(user, snap, { name, start_date, copy_members, owner_id, department_id, code }) {
    const start = start_date || today();
    const at = (o) => (o === null || o === undefined ? null : ext.shiftDate(start, o));
    const active = (uid) => !!uid && !!db.get(`SELECT 1 FROM users WHERE id = ? AND status = 'active' AND deleted_at IS NULL`, uid);
    const P = snap.project || {};
    const t0 = T();
    const pid = db.insert('task_projects', {
      name, code: code || null, description: P.description || null, department_id: department_id || P.department_id || user.department_id || null,
      owner_id: owner_id || user.id, visibility: ['members', 'department', 'public'].includes(P.visibility) ? P.visibility : 'members', status: 'active',
      color: P.color || null, start_date: start, end_date: P.end_offset !== null && P.end_offset !== undefined ? at(P.end_offset) : (snap.duration_days ? at(snap.duration_days - 1) : null),
      dep_mode: P.dep_mode === 'block' ? 'block' : 'warn', dep_auto_shift: P.dep_auto_shift ? 1 : 0, lock_result: P.lock_result ? 1 : 0,
      require_due: P.require_due ? 1 : 0, require_description: P.require_description ? 1 : 0, weight_mode: P.weight_mode === 'hours' ? 'hours' : 'equal',
      created_by: user.id, created_at: t0, updated_at: t0,
    });
    // Thành viên
    const mem = new Map();
    if (copy_members) for (const m of snap.members || []) if (active(m.user_id)) mem.set(m.user_id, m.role === 'manager' ? 'manager' : 'member');
    mem.set(user.id, 'manager');
    if (owner_id && active(owner_id)) mem.set(owner_id, 'manager');
    for (const [uid, role] of mem) db.run('INSERT OR REPLACE INTO task_project_members (project_id, user_id, role) VALUES (?, ?, ?)', pid, uid, role);
    // Nhóm việc
    const secMap = new Map();
    (snap.sections || []).forEach((s, i) => secMap.set(s.key, db.run('INSERT INTO task_sections (project_id, name, sort_order) VALUES (?, ?, ?)', pid, s.name, i).id));
    // Mốc
    for (const m of snap.milestones || []) {
      db.insert('task_milestones', { project_id: pid, name: m.name, date: at(m.offset) || start, status: 'pending', description: m.description || null, created_by: user.id, created_at: t0, updated_at: t0 });
    }
    // Trường tùy chỉnh (giữ điều kiện hiển thị)
    const fieldMap = new Map();
    (snap.fields || []).forEach((f, i) => {
      fieldMap.set(f.key, db.insert('task_fields', {
        project_id: pid, name: f.name, type: f.type, options: ['select', 'multiselect'].includes(f.type) ? JSON.stringify(f.options || []) : null,
        required: f.required ? 1 : 0, show_in_list: f.show_in_list ? 1 : 0, help: f.help || null, sort_order: i + 1, created_by: user.id, created_at: t0, updated_at: t0,
      }));
    });
    for (const f of snap.fields || []) {
      if (f.cond_key && fieldMap.has(f.cond_key)) db.run('UPDATE task_fields SET cond_field_id = ?, cond_values = ? WHERE id = ?', fieldMap.get(f.cond_key), JSON.stringify(f.cond_values || []), fieldMap.get(f.key));
    }
    const fieldType = new Map((snap.fields || []).map((f) => [f.key, f.type]));
    // Công việc: việc cha trước việc con
    const taskMap = new Map();
    const pending = [...(snap.tasks || [])];
    let guard = 0;
    while (pending.length && guard++ < 100000) {
      const t = pending.shift();
      if (t.parent_key && !taskMap.has(t.parent_key)) {
        if (!(snap.tasks || []).some((x) => x.key === t.parent_key)) t.parent_key = null; else { pending.push(t); continue; }
      }
      const people = copy_members;
      const assignee = people && active(t.assignee_id) ? t.assignee_id : user.id;
      const dueDate = t.due_offset !== null && t.due_offset !== undefined ? `${at(t.due_offset)} ${t.due_time || '17:00:00'}` : null;
      let startDate = t.start_offset !== null && t.start_offset !== undefined ? at(t.start_offset) : start;
      if (dueDate && startDate > dueDate.slice(0, 10)) startDate = dueDate.slice(0, 10);
      const id = svc.create(user, {
        project_id: pid, parent_id: t.parent_key ? taskMap.get(t.parent_key) : null, section_id: t.parent_key ? null : (secMap.get(t.section_key) || null),
        title: t.title, description: t.description, expected_output: t.expected_output, assignee_id: assignee, priority: t.priority || 'normal',
        start_date: startDate, due_date: dueDate,
        collaborators: people ? (t.collaborators || []).filter(active) : [], followers: people ? (t.followers || []).filter(active) : [],
        require_approval: t.require_approval ? 1 : 0, estimated_hours: t.estimated_hours, is_urgent: t.is_urgent, is_important: t.is_important,
        labels: t.labels || [],
      }, { checklist: t.checklist || [], silent: true });
      taskMap.set(t.key, id);
      for (const [fk, raw] of Object.entries(t.fields || {})) {
        const nf = fieldMap.get(Number(fk));
        if (!nf) continue;
        if (fieldType.get(Number(fk)) === 'user' && !(people && active(Number(raw)))) continue;
        db.run('INSERT OR REPLACE INTO task_field_values (task_id, field_id, value, updated_at) VALUES (?, ?, ?, ?)', id, nf, raw, t0);
      }
    }
    // Phụ thuộc
    for (const d of snap.deps || []) {
      const a = taskMap.get(d.pred_key); const b = taskMap.get(d.succ_key);
      if (a && b && a !== b) db.run('INSERT OR IGNORE INTO task_dependencies (project_id, predecessor_id, successor_id, type, lag_days, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)', pid, a, b, d.type || 'FS', d.lag_days || 0, user.id, t0);
    }
    return { pid, tasks: taskMap.size, members: [...mem.keys()] };
  }
  const notifyNewProject = (user, pid, name, members) => {
    notify.send(members.filter((u) => u !== user.id), { type: 'project', title: `Bạn được thêm vào dự án: ${name}`, link: `/tasks/projects/${pid}`, actorId: user.id });
    const per = db.all(`SELECT assignee_id, COUNT(*) AS n FROM tasks WHERE project_id = ? AND deleted_at IS NULL AND assignee_id <> ? GROUP BY assignee_id`, pid, user.id);
    for (const x of per) notify.send([x.assignee_id], { type: 'task.assigned', title: `${user.full_name} giao cho bạn ${x.n} công việc trong dự án ${name}`, link: `/tasks/projects/${pid}?view=list`, actorId: user.id });
  };

  const cloneSchema = {
    name: { type: 'string', required: true, max: 200, label: 'Tên dự án mới' }, code: { type: 'string', max: 40 },
    start_date: { type: 'date', required: true, label: 'Ngày bắt đầu' }, copy_members: { type: 'bool' },
    owner_id: { type: 'int' }, department_id: { type: 'int' },
  };
  r.post('/projects/:id/clone', auth.requirePerm('tasks.project.create'), ah(async (req, res) => {
    const p = loadProject(req);
    const data = validate(req.body, cloneSchema);
    const snap = snapshot(p, { includePeople: !!data.copy_members });
    const out = db.tx(() => instantiate(req.user, snap, data));
    ext.projHist(out.pid, req.user.id, 'create', `tạo dự án bằng cách nhân bản dự án "${p.name}" (${out.tasks} công việc)`);
    notifyNewProject(req.user, out.pid, data.name, out.members);
    audit.log(req, 'task_project.clone', 'task_project', out.pid, `Nhân bản dự án ${p.name} thành ${data.name}`, { from: p.id, tasks: out.tasks });
    res.json({ id: out.pid, tasks: out.tasks });
  }));

  // Mẫu dự án: chỉ hiện với người tạo mẫu hoặc người xem được dự án nguồn (mẫu mang tên công việc, nhóm việc,
  // trường tùy chỉnh của dự án nguồn nên không được lộ cho người ngoài dự án riêng). Dự án nguồn đã xóa mềm vẫn
  // được dùng để xét quyền; không còn dự án nguồn thì chỉ người tạo thấy.
  const canSeeTemplate = (user, t) => {
    if (t.created_by === user.id) return true;
    if (!t.source_project_id) return false;
    const p = db.get('SELECT * FROM task_projects WHERE id = ?', t.source_project_id);
    return !!p && svc.canViewProject(user, p);
  };
  r.get('/templates', (req, res) => {
    const rows = db.all(`SELECT t.id, t.name, t.description, t.task_count, t.duration_days, t.source_project_id, t.created_by, t.created_at, t.updated_at, u.full_name AS created_by_name
                         FROM task_templates t LEFT JOIN users u ON u.id = t.created_by WHERE t.deleted_at IS NULL ORDER BY t.name COLLATE NOCASE`);
    res.json(rows.filter((x) => canSeeTemplate(req.user, x)).map((x) => ({ ...x, can_manage: x.created_by === req.user.id || rbac.isAdmin(req.user) })));
  });
  r.get('/templates/:tid', (req, res) => {
    const t = loadTemplate(req, false);
    const data = parseJson(t.data, {});
    res.json({
      id: t.id, name: t.name, description: t.description, task_count: t.task_count, duration_days: t.duration_days,
      sections: (data.sections || []).map((s) => s.name), milestones: data.milestones || [], fields: (data.fields || []).map((f) => ({ name: f.name, type: f.type })),
      tasks: (data.tasks || []).slice(0, 300).map((x) => ({ title: x.title, sub: !!x.parent_key, start_offset: x.start_offset, due_offset: x.due_offset })),
      deps: (data.deps || []).length,
    });
  });
  r.post('/projects/:id/save-template', auth.requirePerm('tasks.project.create'), ah(async (req, res) => {
    const p = loadProject(req, { manage: true });
    const data = validate(req.body, { name: { type: 'string', required: true, max: 200, label: 'Tên mẫu' }, description: { type: 'string', max: 2000 }, include_people: { type: 'bool' } });
    const snap = snapshot(p, { includePeople: !!data.include_people });
    const id = db.insert('task_templates', {
      name: data.name, description: data.description || null, data: JSON.stringify(snap), source_project_id: p.id, task_count: snap.tasks.length,
      duration_days: snap.duration_days, created_by: req.user.id, created_at: T(), updated_at: T(),
    });
    ext.projHist(p.id, req.user.id, 'template', `lưu thành mẫu dự án "${data.name}"`);
    audit.log(req, 'task_template.create', 'task_template', id, `Lưu mẫu dự án ${data.name} từ dự án ${p.name}`);
    res.json({ id });
  }));
  const loadTemplate = (req, manage) => {
    const t = db.get('SELECT * FROM task_templates WHERE id = ? AND deleted_at IS NULL', toInt(req.params.tid));
    // "Không tồn tại" và "không được xem" dùng chung một lời.
    if (!t || !canSeeTemplate(req.user, t)) throw notFound('Không tìm thấy mẫu dự án');
    if (manage && t.created_by !== req.user.id && !rbac.isAdmin(req.user)) throw forbidden('Chỉ người tạo mẫu được sửa, xóa');
    return t;
  };
  r.put('/templates/:tid', ah(async (req, res) => {
    const t = loadTemplate(req, true);
    const data = validate(req.body, { name: { type: 'string', max: 200 }, description: { type: 'string', max: 2000 } }, { partial: true });
    if (data.name === '' || data.name === null) throw badRequest('Tên mẫu là bắt buộc');
    db.update('task_templates', t.id, { ...data, updated_at: T() });
    audit.log(req, 'task_template.update', 'task_template', t.id, `Sửa mẫu dự án ${t.name}`);
    res.json({ ok: true });
  }));
  r.delete('/templates/:tid', ah(async (req, res) => {
    const t = loadTemplate(req, true);
    db.update('task_templates', t.id, { deleted_at: T() });
    audit.log(req, 'task_template.delete', 'task_template', t.id, `Xóa mẫu dự án ${t.name}`);
    res.json({ ok: true });
  }));
  r.post('/templates/:tid/instantiate', auth.requirePerm('tasks.project.create'), ah(async (req, res) => {
    const t = loadTemplate(req, false);
    const data = validate(req.body, cloneSchema);
    const snap = parseJson(t.data, null);
    if (!snap || !Array.isArray(snap.tasks)) throw badRequest('Mẫu dự án bị lỗi dữ liệu');
    const out = db.tx(() => instantiate(req.user, snap, data));
    ext.projHist(out.pid, req.user.id, 'create', `tạo dự án từ mẫu "${t.name}" (${out.tasks} công việc)`);
    notifyNewProject(req.user, out.pid, data.name, out.members);
    audit.log(req, 'task_project.from_template', 'task_project', out.pid, `Tạo dự án ${data.name} từ mẫu ${t.name}`, { template: t.id, tasks: out.tasks });
    res.json({ id: out.pid, tasks: out.tasks });
  }));
}

module.exports = { projectRoutes };
