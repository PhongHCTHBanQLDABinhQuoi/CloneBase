'use strict';
/**
 * API module BẢNG DỮ LIỆU (mount tại /api/tables, đã yêu cầu đăng nhập):
 *  meta, cấu hình biểu mẫu công khai (quản trị), bảng, thành viên và vai trò, cột, kiểm tra công thức, chọn bản ghi (options),
 *  bản ghi (lọc, sắp xếp, tìm, phân trang, sửa trực tiếp, thùng rác, nhật ký sửa), nhập Excel/dán dữ liệu có ánh xạ cột,
 *  xuất Excel, chế độ xem đã lưu, biểu mẫu công khai.
 */
const crypto = require('crypto');
const { ah, validate, badRequest, forbidden, notFound, toInt, paging, sendCsv, now, unaccent } = require('../../core/http');
const { readXlsx } = require('../../lib/xlsx');

const SETTINGS_PERM = 'admin.settings.manage';

function buildRoutes(r, ctx, S) {
  const { db, rbac, audit, settings } = ctx;
  const T = () => now();
  const { key, parseJson, PERM, TYPES, ROLES, LIMITS } = S;
  for (const p of ['id', 'rid', 'cid', 'vid', 'fid']) r.param(p, (req, res, next, v) => (/^\d+$/.test(v) ? next() : next('route')));

  const loadTable = (req, need = 'viewer') => {
    const t = S.getTable(toInt(req.params.id));
    if (!t) throw notFound('Không tìm thấy bảng dữ liệu');
    const role = S.roleOf(req.user, t);
    if (!role) throw forbidden('Bạn không có quyền xem bảng dữ liệu này');
    const rank = { viewer: 1, editor: 2, manager: 3 };
    if (rank[role] < rank[need]) throw forbidden(need === 'manager' ? 'Chỉ người quản lý bảng được thực hiện thao tác này' : 'Bạn chỉ có quyền xem bảng này');
    return { t, role };
  };
  const loadRecord = (t, rid, { trash = false } = {}) => {
    const rec = S.getRecordRow(t.id, rid);
    if (!rec || (!trash && rec.deleted_at) || (trash && !rec.deleted_at)) throw notFound('Không tìm thấy bản ghi');
    return rec;
  };
  const isSecure = (req) => !!(ctx.config.httpsKey || req.secure || (ctx.config.trustProxy && String(req.headers['x-forwarded-proto'] || '').startsWith('https')));
  const publicEnabled = () => settings.get('tables.public_forms_enabled', false) === true;
  const colOut = (c, cols) => {
    const o = { ...c.options };
    if (c.type === 'formula') {
      const byId = new Map(cols.map((x) => [x.id, x.name]));
      o.formula = require('./formula').toDisplay(o.expr, (id) => byId.get(id));
    }
    if (c.type === 'link') { const lt = S.getTable(o.table_id); o.table_name = lt ? lt.name : '(bảng đã xóa)'; }
    return { id: c.id, key: key(c.id), name: c.name, type: c.type, type_label: TYPES[c.type], required: c.required, is_primary: c.is_primary, description: c.description, hidden: c.hidden, width: c.width, options: o };
  };
  const readQuery = (q) => {
    let filters = []; let sort = [];
    try { filters = q.filters ? JSON.parse(String(q.filters)) : []; } catch { throw badRequest('Điều kiện lọc không hợp lệ'); }
    try { sort = q.sort ? JSON.parse(String(q.sort)) : []; } catch { throw badRequest('Sắp xếp không hợp lệ'); }
    return { q: String(q.q || ''), filters: Array.isArray(filters) ? filters : [], sort: Array.isArray(sort) ? sort : [], match: q.match === 'any' ? 'any' : 'all' };
  };

  // ------------------------------------------------------------------ META, CẤU HÌNH
  r.get('/meta', (req, res) => {
    res.json({
      types: TYPES, roles: ROLES, limits: LIMITS, colors: S.CHOICE_COLORS, public_types: [...S.PUBLIC_FORM_TYPES],
      perms: { create: rbac.can(req.user, PERM.create), manage_all: req.user.perms.has(PERM.manageAll), forms: rbac.can(req.user, PERM.forms), settings: rbac.can(req.user, SETTINGS_PERM) },
      public_forms_enabled: publicEnabled(), secure: isSecure(req),
    });
  });
  r.get('/settings', (req, res) => {
    if (!rbac.can(req.user, SETTINGS_PERM)) throw forbidden();
    res.json({
      public_forms_enabled: publicEnabled(), public_rate_ip: Number(settings.get('tables.public_rate_ip', 5)) || 5,
      public_rate_form_day: Number(settings.get('tables.public_rate_form_day', 500)) || 500, secure: isSecure(req), https_configured: !!ctx.config.httpsKey,
      forms_count: db.value(`SELECT COUNT(*) FROM tbl_forms WHERE deleted_at IS NULL AND enabled = 1`) || 0,
    });
  });
  r.put('/settings', ah(async (req, res) => {
    if (!rbac.can(req.user, SETTINGS_PERM)) throw forbidden('Chỉ quản trị hệ thống (quyền cấu hình hệ thống) được thay đổi');
    const d = validate(req.body, {
      public_forms_enabled: { type: 'bool' }, public_rate_ip: { type: 'int', min: 1, max: 100, label: 'Số lần gửi mỗi 10 phút' },
      public_rate_form_day: { type: 'int', min: 10, max: 20000, label: 'Số phản hồi tối đa mỗi ngày' },
    }, { partial: true });
    if (d.public_forms_enabled !== undefined) settings.set('tables.public_forms_enabled', !!d.public_forms_enabled, req.user.id);
    if (d.public_rate_ip !== undefined) settings.set('tables.public_rate_ip', d.public_rate_ip, req.user.id);
    if (d.public_rate_form_day !== undefined) settings.set('tables.public_rate_form_day', d.public_rate_form_day, req.user.id);
    audit.log(req, 'tables.settings', 'settings', null, `Cấu hình biểu mẫu công khai: ${publicEnabled() ? 'bật' : 'tắt'}`, d);
    res.json({ ok: true, public_forms_enabled: publicEnabled() });
  }));

  // ------------------------------------------------------------------ BẢNG
  r.get('/', (req, res) => {
    const v = S.visibleWhere(req.user);
    const q = unaccent(String(req.query.q || '').trim());
    const rows = db.all(`SELECT t.*, u.full_name AS owner_name,
        (SELECT COUNT(*) FROM tbl_records x WHERE x.table_id = t.id AND x.deleted_at IS NULL) AS record_count,
        (SELECT COUNT(*) FROM tbl_columns c WHERE c.table_id = t.id AND c.deleted_at IS NULL) AS column_count,
        (SELECT COUNT(*) FROM tbl_forms f WHERE f.table_id = t.id AND f.deleted_at IS NULL AND f.enabled = 1) AS form_count
      FROM tbl_tables t LEFT JOIN users u ON u.id = t.owner_id
      WHERE t.deleted_at IS NULL AND ${v.where} ORDER BY t.updated_at DESC, t.id DESC`, ...v.params)
      .filter((t) => !q || unaccent(`${t.name} ${t.description || ''}`).includes(q));
    res.json(rows.map((t) => ({ ...t, my_role: S.roleOf(req.user, t) })));
  });
  const tableSchema = {
    name: { type: 'string', required: true, max: 150, label: 'Tên bảng' },
    description: { type: 'string', max: 2000, label: 'Mô tả' },
    owner_id: { type: 'int', label: 'Người quản lý' },
  };
  r.post('/', ah(async (req, res) => {
    if (!rbac.can(req.user, PERM.create)) throw forbidden('Bạn không có quyền tạo bảng dữ liệu');
    const d = validate(req.body, tableSchema);
    const owner = d.owner_id && db.get(`SELECT id FROM users WHERE id = ? AND status = 'active' AND deleted_at IS NULL`, d.owner_id) ? d.owner_id : req.user.id;
    const t = T();
    const id = db.tx(() => {
      const tid = db.insert('tbl_tables', { name: d.name, description: d.description || null, owner_id: owner, created_by: req.user.id, created_at: t, updated_at: t });
      db.insert('tbl_columns', { table_id: tid, name: 'Tên', type: 'text', required: 1, is_primary: 1, options: '{}', sort_order: 0, created_at: t, updated_at: t });
      if (owner !== req.user.id) db.run(`INSERT OR IGNORE INTO tbl_members (table_id, kind, ref_id, role) VALUES (?, 'user', ?, 'manager')`, tid, req.user.id);
      return tid;
    });
    audit.log(req, 'tables.create', 'tables_table', id, `Tạo bảng dữ liệu #${id}`);
    res.json({ id });
  }));
  r.get('/:id', (req, res) => {
    const { t, role } = loadTable(req);
    const cols = S.columnsOf(t.id);
    const out = {
      ...t, my_role: role, owner_name: S.userName(t.owner_id), record_count: S.recordCount(t.id),
      trash_count: db.value('SELECT COUNT(*) FROM tbl_records WHERE table_id = ? AND deleted_at IS NOT NULL', t.id) || 0,
      columns: cols.map((c) => colOut(c, cols)),
      perm: { view: true, edit: role !== 'viewer', manage: role === 'manager', forms: role === 'manager' && rbac.can(req.user, PERM.forms) },
      public_forms_enabled: publicEnabled(),
    };
    res.json(out);
  });
  r.put('/:id', ah(async (req, res) => {
    const { t } = loadTable(req, 'manager');
    const d = validate(req.body, tableSchema, { partial: true });
    if (d.owner_id !== undefined) {
      if (!d.owner_id || !db.get(`SELECT id FROM users WHERE id = ? AND status = 'active' AND deleted_at IS NULL`, d.owner_id)) throw badRequest('Người quản lý không hợp lệ');
    }
    db.update('tbl_tables', t.id, { ...d, updated_at: T() });
    audit.log(req, 'tables.update', 'tables_table', t.id, `Sửa thông tin bảng #${t.id}`, { fields: Object.keys(d).sort() });
    res.json({ ok: true });
  }));
  r.delete('/:id', ah(async (req, res) => {
    const { t } = loadTable(req, 'manager');
    const refs = db.all(`SELECT c.name, tt.name AS table_name FROM tbl_columns c JOIN tbl_tables tt ON tt.id = c.table_id
                         WHERE c.deleted_at IS NULL AND tt.deleted_at IS NULL AND c.type = 'link' AND tt.id <> ? AND json_extract(c.options, '$.table_id') = ?`, t.id, t.id);
    if (refs.length && req.query.force !== '1') {
      throw badRequest(`Bảng đang được liên kết từ: ${refs.map((x) => `${x.table_name} (cột ${x.name})`).join('; ')}. Xóa các cột liên kết trước hoặc xác nhận xóa bắt buộc.`);
    }
    db.tx(() => {
      db.run('UPDATE tbl_tables SET deleted_at = ?, deleted_by = ? WHERE id = ?', T(), req.user.id, t.id);
      db.run('UPDATE tbl_forms SET enabled = 0 WHERE table_id = ?', t.id);
    });
    audit.log(req, 'tables.delete', 'tables_table', t.id, `Xóa bảng dữ liệu #${t.id}`);
    res.json({ ok: true });
  }));

  // ------------------------------------------------------------------ THÀNH VIÊN, VAI TRÒ
  r.get('/:id/members', (req, res) => {
    const { t } = loadTable(req);
    const rows = db.all('SELECT kind, ref_id, role FROM tbl_members WHERE table_id = ? ORDER BY kind DESC, role DESC', t.id).map((m) => ({
      ...m, name: m.kind === 'user' ? S.userName(m.ref_id) : ((db.get('SELECT name FROM departments WHERE id = ?', m.ref_id) || {}).name || `Phòng #${m.ref_id}`),
    }));
    res.json({ owner_id: t.owner_id, owner_name: S.userName(t.owner_id), members: rows });
  });
  r.put('/:id/members', ah(async (req, res) => {
    const { t } = loadTable(req, 'manager');
    const list = Array.isArray(req.body.members) ? req.body.members : null;
    if (!list) throw badRequest('Danh sách thành viên không hợp lệ');
    if (list.length > 300) throw badRequest('Tối đa 300 người hoặc phòng');
    const clean = new Map();
    for (const m of list) {
      const kind = m && m.kind === 'dept' ? 'dept' : 'user';
      const ref = toInt(m && m.ref_id);
      const role = m && ROLES[m.role] ? m.role : null;
      if (!ref || !role) throw badRequest('Thành viên hoặc vai trò không hợp lệ');
      const ok = kind === 'user' ? db.get('SELECT 1 FROM users WHERE id = ? AND deleted_at IS NULL', ref) : db.get('SELECT 1 FROM departments WHERE id = ? AND deleted_at IS NULL', ref);
      if (!ok) throw badRequest(kind === 'user' ? `Người dùng #${ref} không tồn tại` : `Phòng #${ref} không tồn tại`);
      clean.set(`${kind}:${ref}`, { kind, ref, role });
    }
    let owner = t.owner_id;
    if (req.body.owner_id !== undefined) {
      owner = toInt(req.body.owner_id);
      if (!owner || !db.get(`SELECT 1 FROM users WHERE id = ? AND status = 'active' AND deleted_at IS NULL`, owner)) throw badRequest('Người quản lý chính không hợp lệ');
    }
    db.tx(() => {
      db.run('DELETE FROM tbl_members WHERE table_id = ?', t.id);
      for (const m of clean.values()) db.run('INSERT INTO tbl_members (table_id, kind, ref_id, role) VALUES (?, ?, ?, ?)', t.id, m.kind, m.ref, m.role);
      db.run('UPDATE tbl_tables SET owner_id = ?, updated_at = ? WHERE id = ?', owner, T(), t.id);
    });
    // Người thao tác tự hạ quyền của mình: vẫn cho lưu nhưng báo lại vai trò mới
    audit.log(req, 'tables.members', 'tables_table', t.id, `Cập nhật phân quyền bảng #${t.id}`, { owner_id: owner, members: [...clean.values()] });
    res.json({ ok: true, my_role: S.roleOf(req.user, S.getTable(t.id)) });
  }));

  // ------------------------------------------------------------------ CỘT
  const colSchema = {
    name: { type: 'string', required: true, max: 100, label: 'Tên cột' },
    type: { type: 'enum', values: Object.keys(TYPES), required: true, label: 'Kiểu cột' },
    required: { type: 'bool' }, hidden: { type: 'bool' },
    description: { type: 'string', max: 500, label: 'Mô tả' },
    width: { type: 'int', min: 60, max: 800 },
    options: { type: 'json' },
  };
  const assertName = (cols, name, exceptId = null) => {
    const k = unaccent(name).trim();
    if (/[{}]/.test(name)) throw badRequest('Tên cột không được chứa dấu ngoặc nhọn { }');
    if (cols.some((c) => c.id !== exceptId && unaccent(c.name).trim() === k)) throw badRequest(`Đã có cột tên "${name}"`);
  };
  r.post('/:id/columns', ah(async (req, res) => {
    const { t } = loadTable(req, 'manager');
    const d = validate(req.body, colSchema);
    const cols = S.columnsOf(t.id);
    if (cols.length >= LIMITS.columns) throw badRequest(`Mỗi bảng tối đa ${LIMITS.columns} cột`);
    assertName(cols, d.name);
    const options = S.normOptions(req.user, t, cols, d.type, d.options || {}, null);
    const ts = T();
    const cid = db.tx(() => {
      const id = db.insert('tbl_columns', {
        table_id: t.id, name: d.name, type: d.type, required: d.type === 'formula' || d.type === 'checkbox' ? 0 : (d.required ? 1 : 0), is_primary: 0,
        options: JSON.stringify(options), description: d.description || null, hidden: d.hidden ? 1 : 0, width: d.width || null,
        sort_order: (db.value('SELECT MAX(sort_order) FROM tbl_columns WHERE table_id = ?', t.id) || 0) + 1, created_at: ts, updated_at: ts,
      });
      db.run('UPDATE tbl_tables SET updated_at = ? WHERE id = ?', ts, t.id);
      return id;
    });
    if (d.type === 'formula') {
      // Kiểm vòng lại với id thật, rồi tính cho mọi bản ghi
      const all = S.columnsOf(t.id);
      S.compileUserFormula(all, require('./formula').toDisplay(options.expr, (id) => (all.find((c) => c.id === id) || {}).name), cid);
      S.reindexAll(t.id);
    }
    audit.log(req, 'tables.column.create', 'tables_table', t.id, `Thêm cột #${cid} (${TYPES[d.type]}) vào bảng #${t.id}`);
    res.json({ id: cid });
  }));
  const CONVERTIBLE = new Set(['text', 'longtext', 'number', 'currency', 'date', 'select', 'multiselect', 'checkbox', 'user']);
  r.put('/:id/columns/:cid', ah(async (req, res) => {
    const { t } = loadTable(req, 'manager');
    const cols = S.columnsOf(t.id);
    const col = cols.find((c) => c.id === toInt(req.params.cid));
    if (!col) throw notFound('Không tìm thấy cột');
    const d = validate(req.body, colSchema, { partial: true });
    if (d.name !== undefined) assertName(cols, d.name, col.id);
    const newType = d.type || col.type;
    if (col.is_primary && newType !== 'text') throw badRequest('Cột "Tên" luôn là kiểu Văn bản');
    if (newType !== col.type && (!CONVERTIBLE.has(newType) || !CONVERTIBLE.has(col.type))) {
      throw badRequest(`Không đổi được kiểu cột từ ${TYPES[col.type]} sang ${TYPES[newType]}; hãy tạo cột mới`);
    }
    if (newType !== col.type) {
      const users = cols.filter((c) => c.type === 'formula' && (c.options.refs || []).includes(col.id));
      if (users.length) throw badRequest(`Cột đang được dùng trong công thức: ${users.map((c) => c.name).join(', ')}`);
    }
    const rawOpts = d.options !== undefined ? { ...(d.options || {}) } : { ...col.options };
    if (newType === 'formula' && d.options && d.options.formula === undefined && col.options.expr) {
      rawOpts.formula = require('./formula').toDisplay(col.options.expr, (id) => (cols.find((c) => c.id === id) || {}).name);
    }
    // Đổi tên lựa chọn: [{label, old}] — ghi nhận để cập nhật dữ liệu
    const renames = new Map();
    if ((newType === 'select' || newType === 'multiselect') && Array.isArray(rawOpts.choices)) {
      for (const c of rawOpts.choices) if (c && c.old && c.label && c.old !== c.label) renames.set(String(c.old), String(c.label).trim());
    }
    // Chuyển từ kiểu khác sang chọn một/chọn nhiều: tự tạo danh sách lựa chọn từ dữ liệu hiện có
    if ((newType === 'select' || newType === 'multiselect') && col.type !== 'select' && col.type !== 'multiselect' && (!rawOpts.choices || !rawOpts.choices.length)) {
      const seen = new Map();
      for (const r0 of db.all('SELECT data FROM tbl_records WHERE table_id = ? AND deleted_at IS NULL', t.id)) {
        const txt = S.textOf(col, parseJson(r0.data, {})[key(col.id)]);
        for (const part of (newType === 'multiselect' ? txt.split(/;\s*/) : [txt])) { const p = part.trim().slice(0, 120); if (p && !seen.has(unaccent(p)) && seen.size < LIMITS.choices) seen.set(unaccent(p), p); }
      }
      rawOpts.choices = [...seen.values()].map((label) => ({ label }));
    }
    const options = S.normOptions(req.user, t, cols, newType, rawOpts, col.id, col);
    const required = col.is_primary ? 1 : (newType === 'formula' || newType === 'checkbox' ? 0 : (d.required !== undefined ? (d.required ? 1 : 0) : (col.required ? 1 : 0)));
    db.update('tbl_columns', col.id, {
      name: d.name, type: newType, required, description: d.description, hidden: d.hidden === undefined ? undefined : (d.hidden ? 1 : 0),
      width: d.width, options: JSON.stringify(options), updated_at: T(),
    });
    const after = { ...col, type: newType, options };
    let mutate = null;
    if (newType !== col.type) {
      mutate = (data) => {
        const k = key(col.id);
        if (data[k] === undefined) return;
        const txt = S.textOf(col, data[k]);
        delete data[k];
        if (!txt) return;
        try { const v = S.cleanValue(after, newType === 'multiselect' ? txt.split(/;\s*/) : txt, { lenient: true }); if (!S.isEmpty(v) && !(newType === 'checkbox' && !v)) data[k] = v; } catch (_) { /* không chuyển được: để trống */ }
      };
    } else if (newType === 'select' || newType === 'multiselect') {
      const labels = new Set(options.choices.map((c) => c.label));
      mutate = (data) => {
        const k = key(col.id);
        if (data[k] === undefined) return;
        if (newType === 'select') { const v = renames.get(data[k]) || data[k]; if (labels.has(v)) data[k] = v; else delete data[k]; } else {
          const v = (Array.isArray(data[k]) ? data[k] : [data[k]]).map((x) => renames.get(x) || x).filter((x) => labels.has(x));
          if (v.length) data[k] = [...new Set(v)]; else delete data[k];
        }
      };
    } else if (newType === 'user' && !!col.options.multi !== !!options.multi) {
      mutate = (data) => { const k = key(col.id); if (data[k] === undefined) return; data[k] = options.multi ? (Array.isArray(data[k]) ? data[k] : [data[k]]) : (Array.isArray(data[k]) ? data[k][0] : data[k]); };
    } else if (newType === 'link' && col.options.multi && !options.multi) {
      mutate = (data) => { const k = key(col.id); if (Array.isArray(data[k]) && data[k].length > 1) data[k] = data[k].slice(0, 1); };
    }
    const needReindex = mutate || newType === 'formula';
    if (needReindex) S.reindexAll(t.id, mutate);
    audit.log(req, 'tables.column.update', 'tables_table', t.id, `Sửa cột #${col.id} của bảng #${t.id}`, { type: newType });
    res.json({ ok: true });
  }));
  r.delete('/:id/columns/:cid', ah(async (req, res) => {
    const { t } = loadTable(req, 'manager');
    const cols = S.columnsOf(t.id);
    const col = cols.find((c) => c.id === toInt(req.params.cid));
    if (!col) throw notFound('Không tìm thấy cột');
    if (col.is_primary) throw badRequest('Không xóa được cột "Tên" (cột chính của bảng)');
    const users = cols.filter((c) => c.type === 'formula' && (c.options.refs || []).includes(col.id));
    if (users.length) throw badRequest(`Cột đang được dùng trong công thức: ${users.map((c) => c.name).join(', ')}`);
    const formUse = db.all('SELECT id, name, fields FROM tbl_forms WHERE table_id = ? AND deleted_at IS NULL', t.id)
      .filter((f) => (parseJson(f.fields, []) || []).some((x) => Number(x.col_id) === col.id));
    db.tx(() => {
      db.run('UPDATE tbl_columns SET deleted_at = ? WHERE id = ?', T(), col.id);
      for (const f of formUse) {
        db.run('UPDATE tbl_forms SET fields = ? WHERE id = ?', JSON.stringify((parseJson(f.fields, []) || []).filter((x) => Number(x.col_id) !== col.id)), f.id);
      }
      // Bảng khác đang tra cứu cột này qua liên kết: bỏ khỏi danh sách tra cứu
      for (const lc of db.all(`SELECT id, options FROM tbl_columns WHERE deleted_at IS NULL AND type = 'link' AND json_extract(options, '$.table_id') = ?`, t.id)) {
        const o = parseJson(lc.options, {});
        if ((o.lookup_cols || []).includes(col.id)) { o.lookup_cols = o.lookup_cols.filter((x) => x !== col.id); db.run('UPDATE tbl_columns SET options = ? WHERE id = ?', JSON.stringify(o), lc.id); }
      }
    });
    S.reindexAll(t.id, (data) => { delete data[key(col.id)]; });
    audit.log(req, 'tables.column.delete', 'tables_table', t.id, `Xóa cột #${col.id} của bảng #${t.id}`);
    res.json({ ok: true, forms_updated: formUse.length });
  }));
  r.post('/:id/columns/reorder', ah(async (req, res) => {
    const { t } = loadTable(req, 'manager');
    const ids = (Array.isArray(req.body.ids) ? req.body.ids : []).map(Number);
    const cols = S.columnsOf(t.id);
    const primary = S.primaryCol(cols);
    const order = [primary.id, ...ids.filter((id) => id !== primary.id && cols.some((c) => c.id === id))];
    for (const c of cols) if (!order.includes(c.id)) order.push(c.id);
    db.tx(() => order.forEach((id, i) => db.run('UPDATE tbl_columns SET sort_order = ? WHERE id = ? AND table_id = ?', i, id, t.id)));
    res.json({ ok: true });
  }));
  r.post('/:id/formula/check', ah(async (req, res) => {
    const { t } = loadTable(req, 'manager');
    const cols = S.columnsOf(t.id);
    const cid = toInt(req.body.col_id);
    try {
      const out = S.compileUserFormula(cols, req.body.formula, cid || null);
      // Thử tính với bản ghi mới nhất
      const last = db.get('SELECT data FROM tbl_records WHERE table_id = ? AND deleted_at IS NULL ORDER BY id DESC LIMIT 1', t.id);
      let sample = null;
      if (last) {
        const data = parseJson(last.data, {});
        const tmp = [...cols.filter((c) => c.id !== cid), { id: -1, name: '__thu', type: 'formula', options: { expr: out.expr, refs: out.refs, decimals: 6 } }];
        S.computeFormulas(tmp, data);
        sample = data[key(-1)] ?? null;
      }
      res.json({ ok: true, refs: out.refs.map((id) => (cols.find((c) => c.id === id) || {}).name), sample });
    } catch (e) {
      if (e.status === 400) return res.json({ ok: false, error: e.message });
      throw e;
    }
  }));

  // ------------------------------------------------------------------ CHỌN BẢN GHI (trường "Từ bảng dữ liệu", ô liên kết)
  r.get('/:id/options', (req, res) => {
    const t = S.getTable(toInt(req.params.id));
    if (!t || !S.canView(req.user, t)) throw forbidden('Bạn không có quyền xem bảng dữ liệu này');
    res.json(S.publicApi.options(t.id, String(req.query.q || ''), req.user, { limit: toInt(req.query.limit) || 50 }));
  });

  // ------------------------------------------------------------------ BẢN GHI
  r.get('/:id/records', (req, res) => {
    const { t } = loadTable(req);
    const cols = S.columnsOf(t.id);
    const qq = readQuery(req.query);
    const { page, size, offset } = paging(req.query, 50, 1000);
    const bq = S.buildQuery(t, cols, req.user, { ...qq, trash: req.query.trash === '1' });
    const total = db.value(`SELECT COUNT(*) FROM tbl_records r WHERE ${bq.where}`, ...bq.params);
    const rows = db.all(`SELECT r.* FROM tbl_records r WHERE ${bq.where} ORDER BY ${bq.order} LIMIT ? OFFSET ?`, ...bq.params, ...bq.orderParams, size, offset);
    res.json({ total, page, size, records: S.decorate(req.user, cols, rows) });
  });
  r.post('/:id/records', ah(async (req, res) => {
    const { t } = loadTable(req, 'editor');
    const cols = S.columnsOf(t.id);
    const id = db.tx(() => {
      S.assertCapacity(t.id);
      const { data } = S.prepare(req.user, t, cols, (req.body && req.body.data) || {});
      return S.insertRecord(req.user, t, cols, data, { source: 'app' });
    });
    const rec = S.getRecordRow(t.id, id);
    audit.log(req, 'tables.record.create', 'tables_record', id, `Thêm bản ghi #${id} vào bảng #${t.id}`);
    ctx.events.emit('tables.record.created', { id, type: 'tables.record', table_id: t.id, table_name: t.name, title: rec.label || '', actor_id: req.user.id, source: 'app' });
    res.json({ id, record: S.decorate(req.user, cols, [rec])[0] });
  }));
  r.post('/:id/records/bulk-delete', ah(async (req, res) => {
    const { t } = loadTable(req, 'editor');
    const ids = [...new Set((Array.isArray(req.body.ids) ? req.body.ids : []).map(Number).filter(Number.isInteger))].slice(0, 5000);
    if (!ids.length) throw badRequest('Chưa chọn bản ghi');
    const ts = T();
    let n = 0;
    db.tx(() => {
      for (const id of ids) {
        const ch = db.run('UPDATE tbl_records SET deleted_at = ?, deleted_by = ? WHERE id = ? AND table_id = ? AND deleted_at IS NULL', ts, req.user.id, id, t.id).changes;
        if (ch) { n++; S.hist(id, t.id, req.user.id, 'delete'); }
      }
    });
    audit.log(req, 'tables.record.bulk_delete', 'tables_table', t.id, `Chuyển ${n} bản ghi của bảng #${t.id} vào thùng rác`);
    res.json({ ok: true, deleted: n });
  }));
  r.get('/:id/records/:rid', (req, res) => {
    const { t, role } = loadTable(req);
    const cols = S.columnsOf(t.id);
    const rec = S.getRecordRow(t.id, toInt(req.params.rid));
    if (!rec) throw notFound('Không tìm thấy bản ghi');
    const out = S.decorate(req.user, cols, [rec])[0];
    // Nhãn bản ghi nguồn trong lịch sử của cột liên kết bị che khi người xem không xem được bảng nguồn.
    out.history = S.maskHistory(req.user, t.id, db.all(`SELECT h.*, u.full_name AS user_name FROM tbl_record_history h LEFT JOIN users u ON u.id = h.user_id
                          WHERE h.record_id = ? ORDER BY h.id DESC LIMIT 200`, rec.id).map((h) => ({ ...h, changes: parseJson(h.changes, null) })));
    out.form_name = rec.form_id ? (db.get('SELECT name FROM tbl_forms WHERE id = ?', rec.form_id) || {}).name : null;
    out.can_edit = role !== 'viewer' && !rec.deleted_at;
    res.json(out);
  });
  r.put('/:id/records/:rid', ah(async (req, res) => {
    const { t } = loadTable(req, 'editor');
    const cols = S.columnsOf(t.id);
    const rec = loadRecord(t, toInt(req.params.rid));
    const changes = db.tx(() => {
      const { data } = S.prepare(req.user, t, cols, (req.body && req.body.data) || {}, { current: rec, partial: true });
      return S.updateRecord(req.user, t, cols, rec, data);
    });
    const after = S.getRecordRow(t.id, rec.id);
    if (changes.length) audit.log(req, 'tables.record.update', 'tables_record', rec.id, `Sửa bản ghi #${rec.id} của bảng #${t.id}`, { cols: changes.map((c) => c.c) });
    res.json({ ok: true, changed: changes.length, record: S.decorate(req.user, cols, [after])[0] });
  }));
  r.delete('/:id/records/:rid', ah(async (req, res) => {
    const { t } = loadTable(req, 'editor');
    const rec = loadRecord(t, toInt(req.params.rid));
    db.tx(() => {
      db.run('UPDATE tbl_records SET deleted_at = ?, deleted_by = ? WHERE id = ?', T(), req.user.id, rec.id);
      S.hist(rec.id, t.id, req.user.id, 'delete');
    });
    audit.log(req, 'tables.record.delete', 'tables_record', rec.id, `Chuyển bản ghi #${rec.id} của bảng #${t.id} vào thùng rác`);
    res.json({ ok: true });
  }));
  r.post('/:id/records/:rid/restore', ah(async (req, res) => {
    const { t } = loadTable(req, 'editor');
    const rec = loadRecord(t, toInt(req.params.rid), { trash: true });
    db.tx(() => {
      S.assertCapacity(t.id);
      db.run('UPDATE tbl_records SET deleted_at = NULL, deleted_by = NULL, updated_at = ? WHERE id = ?', T(), rec.id);
      S.hist(rec.id, t.id, req.user.id, 'restore');
    });
    audit.log(req, 'tables.record.restore', 'tables_record', rec.id, `Khôi phục bản ghi #${rec.id} của bảng #${t.id}`);
    res.json({ ok: true });
  }));
  function purge(user, t, rec) {
    const ids = db.all(`SELECT id FROM files WHERE entity = 'tables_record' AND entity_id = ? AND deleted_at IS NULL`, rec.id).map((f) => f.id);
    if (ids.length) db.run(`UPDATE files SET deleted_at = ?, deleted_by = ? WHERE id IN (${ids.map(() => '?').join(',')})`, T(), user.id, ...ids);
    db.run('DELETE FROM tbl_record_history WHERE record_id = ?', rec.id);
    db.run(`DELETE FROM comments WHERE entity = 'tables_record' AND entity_id = ?`, rec.id);
    db.run('DELETE FROM tbl_records WHERE id = ?', rec.id);
  }
  r.delete('/:id/records/:rid/purge', ah(async (req, res) => {
    const { t } = loadTable(req, 'manager');
    const rec = loadRecord(t, toInt(req.params.rid), { trash: true });
    db.tx(() => purge(req.user, t, rec));
    audit.log(req, 'tables.record.purge', 'tables_table', t.id, `Xóa vĩnh viễn bản ghi #${rec.id} của bảng #${t.id}`);
    res.json({ ok: true });
  }));
  r.post('/:id/trash/empty', ah(async (req, res) => {
    const { t } = loadTable(req, 'manager');
    const rows = db.all('SELECT * FROM tbl_records WHERE table_id = ? AND deleted_at IS NOT NULL', t.id);
    db.tx(() => rows.forEach((rec) => purge(req.user, t, rec)));
    audit.log(req, 'tables.trash.empty', 'tables_table', t.id, `Dọn thùng rác bảng #${t.id}: xóa vĩnh viễn ${rows.length} bản ghi`);
    res.json({ ok: true, purged: rows.length });
  }));

  // ------------------------------------------------------------------ XUẤT EXCEL
  r.get('/:id/export', ah(async (req, res) => {
    const { t } = loadTable(req);
    const cols = S.columnsOf(t.id);
    const qq = readQuery(req.query);
    const hidden = new Set(String(req.query.hidden || '').split(',').map(Number).filter(Boolean));
    const bq = S.buildQuery(t, cols, req.user, qq);
    const rows = db.all(`SELECT r.* FROM tbl_records r WHERE ${bq.where} ORDER BY ${bq.order} LIMIT ${LIMITS.records}`, ...bq.params, ...bq.orderParams);
    const recs = S.decorate(req.user, cols, rows);
    const out = cols.filter((c) => !hidden.has(c.id)).map((c) => ({
      label: c.name, type: ['number', 'currency', 'formula'].includes(c.type) ? 'number' : (c.type === 'date' ? 'date' : 'text'), width: c.type === 'longtext' ? 50 : 20,
      value: (rec) => {
        const v = rec.data[key(c.id)];
        if (c.type === 'link') return (rec.links[key(c.id)] || []).map((l) => (l.hidden ? `#${l.id}` : l.label)).join('; ');
        if (c.type === 'file') return (rec.files[key(c.id)] || []).map((f) => f.original_name).join('; ');
        if (['number', 'currency', 'formula'].includes(c.type)) return typeof v === 'number' ? v : '';
        if (c.type === 'date') return v || '';
        return S.textOf(c, v);
      },
    }));
    out.unshift({ label: 'STT', key: 'seq', type: 'number', width: 8 });
    out.push({ label: 'Ngày tạo', value: (rec) => rec.created_at, type: 'date', width: 18 });
    audit.log(req, 'tables.export', 'tables_table', t.id, `Xuất ${recs.length} bản ghi bảng #${t.id}`);
    const fname = `${t.name.replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 80) || 'bang-du-lieu'}.csv`;
    sendCsv(res, fname, out, recs);
  }));

  // ------------------------------------------------------------------ NHẬP EXCEL / DÁN DỮ LIỆU
  r.post('/:id/import/parse', ah(async (req, res) => {
    loadTable(req, 'editor');
    const b64 = String((req.body && req.body.file_b64) || '');
    if (!b64) throw badRequest('Chưa chọn tệp Excel');
    const buf = Buffer.from(b64, 'base64');
    if (buf.length > 3.5 * 1024 * 1024) throw badRequest('Tệp Excel quá lớn (tối đa 3,5 MB); hãy chia nhỏ hoặc dán dữ liệu');
    let sheets;
    try { sheets = readXlsx(buf); } catch (e) { throw badRequest('Không đọc được tệp Excel (.xlsx). Hãy lưu lại tệp dạng .xlsx rồi thử lại'); }
    res.json({ sheets: sheets.map((s) => ({ name: s.name, total: s.rows.length, rows: s.rows.slice(0, LIMITS.records + 1).map((row) => row.map((v) => (v === null || v === undefined ? '' : (typeof v === 'boolean' ? (v ? '1' : '0') : String(v).slice(0, 20000))))) })) });
  }));
  r.post('/:id/import', ah(async (req, res) => {
    const { t, role } = loadTable(req, 'editor');
    const cols = S.columnsOf(t.id);
    const body = req.body || {};
    const rows = Array.isArray(body.rows) ? body.rows : null;
    if (!rows) throw badRequest('Không có dữ liệu nhập');
    if (rows.length > 2000) throw badRequest('Mỗi lần gửi tối đa 2.000 dòng');
    const mapping = (Array.isArray(body.mapping) ? body.mapping : []).map((x) => (x ? toInt(x) : null));
    const targets = new Map(cols.filter((c) => c.type !== 'formula').map((c) => [c.id, c]));
    if (!mapping.some((m) => m && targets.has(m))) throw badRequest('Cần ghép ít nhất một cột dữ liệu với cột của bảng');
    const primary = S.primaryCol(cols);
    if (!mapping.includes(primary.id)) throw badRequest(`Cần ghép một cột với cột "${primary.name}"`);
    const dry = body.dry_run === true || body.dry_run === 1 || body.dry_run === '1';
    const addChoices = (body.add_choices === true || body.add_choices === 1) && role === 'manager';
    const startLine = toInt(body.start_line) || 2;
    const newChoices = new Map(); // colId → [label]
    const addChoice = addChoices ? (col, label) => {
      const list = newChoices.get(col.id) || [];
      const ex = list.find((x) => unaccent(x) === unaccent(label));
      if (ex) return ex;
      if ((col.options.choices || []).length + list.length >= LIMITS.choices) throw badRequest(`"${col.name}": vượt quá ${LIMITS.choices} lựa chọn`);
      list.push(label); newChoices.set(col.id, list);
      return label;
    } : null;
    const errors = []; const ready = [];
    rows.forEach((row, i) => {
      if (!Array.isArray(row) || row.every((v) => v === null || v === undefined || String(v).trim() === '')) return;
      const input = {};
      mapping.forEach((cid, idx) => {
        if (!cid || !targets.has(cid)) return;
        const col = targets.get(cid);
        let v = row[idx];
        if (v === undefined || v === null || String(v).trim() === '') return;
        if (col.type === 'multiselect' || col.type === 'link' || (col.type === 'user' && col.options.multi)) v = String(v).split(/[;\n]|,(?!\d)/).map((x) => x.trim()).filter(Boolean);
        if (col.type === 'file') return;
        input[key(cid)] = v;
      });
      try {
        const { data } = S.prepare(req.user, t, cols, input, { lenient: true, addChoice });
        ready.push({ line: startLine + i, data });
      } catch (e) {
        if (e.status !== 400) throw e;
        if (errors.length < 200) errors.push({ line: startLine + i, error: e.message });
        else errors.push(null);
      }
    });
    const errCount = errors.length;
    if (dry) {
      return res.json({ ok: true, valid: ready.length, errors: errors.filter(Boolean), error_count: errCount, new_choices: Object.fromEntries([...newChoices].map(([k, v]) => [k, v])) });
    }
    if (errCount && body.skip_errors !== true) return res.status(400).json({ error: `Có ${errCount} dòng lỗi; sửa dữ liệu hoặc chọn bỏ qua dòng lỗi`, details: { errors: errors.filter(Boolean) } });
    let created = 0;
    db.tx(() => {
      S.assertCapacity(t.id, ready.length);
      if (newChoices.size) {
        for (const [cid, labels] of newChoices) {
          const col = cols.find((c) => c.id === cid);
          const choices = [...(col.options.choices || []), ...labels.map((label, i) => ({ label, color: S.CHOICE_COLORS[((col.options.choices || []).length + i) % S.CHOICE_COLORS.length] }))];
          col.options.choices = choices;
          db.run('UPDATE tbl_columns SET options = ?, updated_at = ? WHERE id = ?', JSON.stringify(col.options), T(), cid);
        }
      }
      for (const x of ready) { S.insertRecord(req.user, t, cols, x.data, { source: 'import', note: body.file_name ? `Nhập từ ${String(body.file_name).slice(0, 120)}` : 'Nhập dữ liệu' }); created++; }
    });
    audit.log(req, 'tables.import', 'tables_table', t.id, `Nhập ${created} bản ghi vào bảng #${t.id}${errCount ? `, bỏ qua ${errCount} dòng lỗi` : ''}`);
    res.json({ ok: true, created, skipped: errCount, errors: errors.filter(Boolean) });
  }));

  // ------------------------------------------------------------------ CHẾ ĐỘ XEM
  const viewSchema = {
    name: { type: 'string', required: true, max: 100, label: 'Tên chế độ xem' },
    shared: { type: 'bool' },
    config: { type: 'json', required: true, label: 'Cấu hình' },
  };
  const cleanViewConfig = (cfg, cols) => {
    const c = cfg && typeof cfg === 'object' ? cfg : {};
    const ids = new Set(cols.map((x) => x.id));
    const colRef = (v) => (/^_(seq|created_at|updated_at|created_by)$/.test(String(v)) ? String(v) : (ids.has(Number(String(v).replace(/^c/, ''))) ? `c${Number(String(v).replace(/^c/, ''))}` : null));
    return {
      mode: c.mode === 'kanban' ? 'kanban' : 'grid',
      q: String(c.q || '').slice(0, 200),
      match: c.match === 'any' ? 'any' : 'all',
      filters: (Array.isArray(c.filters) ? c.filters : []).slice(0, 30).map((f) => ({ col: colRef(f && f.col), op: String((f && f.op) || '').slice(0, 20), value: f && f.value !== undefined ? String(f.value).slice(0, 200) : '', value2: f && f.value2 ? String(f.value2).slice(0, 40) : undefined })).filter((f) => f.col),
      sort: (Array.isArray(c.sort) ? c.sort : []).slice(0, 3).map((s) => ({ col: colRef(s && s.col), dir: s && s.dir === 'desc' ? 'desc' : 'asc' })).filter((s) => s.col),
      group_col: c.group_col && ids.has(Number(String(c.group_col).replace(/^c/, ''))) ? Number(String(c.group_col).replace(/^c/, '')) : null,
      hidden: (Array.isArray(c.hidden) ? c.hidden : []).map(Number).filter((x) => ids.has(x)),
      size: [20, 50, 100, 200].includes(Number(c.size)) ? Number(c.size) : 50,
    };
  };
  r.get('/:id/views', (req, res) => {
    const { t } = loadTable(req);
    res.json(db.all(`SELECT v.*, u.full_name AS created_by_name FROM tbl_views v LEFT JOIN users u ON u.id = v.created_by
                     WHERE v.table_id = ? AND v.deleted_at IS NULL AND (v.shared = 1 OR v.created_by = ?) ORDER BY v.shared DESC, v.name`, t.id, req.user.id)
      .map((v) => ({ ...v, config: parseJson(v.config, {}), shared: !!v.shared, mine: v.created_by === req.user.id })));
  });
  r.post('/:id/views', ah(async (req, res) => {
    const { t, role } = loadTable(req);
    const d = validate(req.body, viewSchema);
    if (d.shared && role !== 'manager') throw forbidden('Chỉ người quản lý bảng được lưu chế độ xem dùng chung');
    if ((db.value('SELECT COUNT(*) FROM tbl_views WHERE table_id = ? AND deleted_at IS NULL AND created_by = ?', t.id, req.user.id) || 0) >= 50) throw badRequest('Tối đa 50 chế độ xem mỗi người');
    const ts = T();
    const id = db.insert('tbl_views', { table_id: t.id, name: d.name, shared: d.shared ? 1 : 0, config: JSON.stringify(cleanViewConfig(d.config, S.columnsOf(t.id))), created_by: req.user.id, created_at: ts, updated_at: ts });
    res.json({ id });
  }));
  const loadView = (req, t, role) => {
    const v = db.get('SELECT * FROM tbl_views WHERE id = ? AND table_id = ? AND deleted_at IS NULL', toInt(req.params.vid), t.id);
    if (!v) throw notFound('Không tìm thấy chế độ xem');
    if (v.created_by !== req.user.id && !(v.shared && role === 'manager')) throw forbidden('Bạn không sửa được chế độ xem này');
    return v;
  };
  r.put('/:id/views/:vid', ah(async (req, res) => {
    const { t, role } = loadTable(req);
    const v = loadView(req, t, role);
    const d = validate(req.body, viewSchema, { partial: true });
    if (d.shared && role !== 'manager') throw forbidden('Chỉ người quản lý bảng được lưu chế độ xem dùng chung');
    db.update('tbl_views', v.id, { name: d.name, shared: d.shared === undefined ? undefined : (d.shared ? 1 : 0), config: d.config ? JSON.stringify(cleanViewConfig(d.config, S.columnsOf(t.id))) : undefined, updated_at: T() });
    res.json({ ok: true });
  }));
  r.delete('/:id/views/:vid', ah(async (req, res) => {
    const { t, role } = loadTable(req);
    const v = loadView(req, t, role);
    db.run('UPDATE tbl_views SET deleted_at = ? WHERE id = ?', T(), v.id);
    res.json({ ok: true });
  }));

  // ------------------------------------------------------------------ BIỂU MẪU CÔNG KHAI (quản lý)
  const formOut = (f) => ({ ...f, fields: parseJson(f.fields, []), enabled: !!f.enabled, url: `/form.html?f=${encodeURIComponent(f.token)}` });
  const formSchema = {
    name: { type: 'string', required: true, max: 200, label: 'Tên biểu mẫu' },
    intro: { type: 'string', max: 4000, label: 'Lời giới thiệu' },
    thanks: { type: 'string', max: 2000, label: 'Lời cảm ơn' },
    enabled: { type: 'bool' },
    fields: { type: 'array', required: true, label: 'Các trường' },
  };
  function cleanFormFields(t, list) {
    const cols = S.columnsOf(t.id);
    const out = []; const seen = new Set();
    for (const f of list.slice(0, 60)) {
      const col = cols.find((c) => c.id === toInt(f && f.col_id));
      if (!col || seen.has(col.id)) continue;
      if (!S.PUBLIC_FORM_TYPES.has(col.type)) throw badRequest(`Cột "${col.name}" (${TYPES[col.type]}) không dùng được trong biểu mẫu công khai`);
      seen.add(col.id);
      out.push({
        col_id: col.id, label: S.stripCtl(String((f.label || col.name)), false).trim().slice(0, 200) || col.name,
        required: !!f.required || col.required, help: f.help ? S.stripCtl(String(f.help), true).slice(0, 500) : '',
      });
    }
    if (!out.length) throw badRequest('Biểu mẫu cần ít nhất một trường');
    const missing = cols.filter((c) => c.required && c.type !== 'formula' && !seen.has(c.id));
    if (missing.length) throw badRequest(`Biểu mẫu phải có các cột bắt buộc của bảng: ${missing.map((c) => c.name).join(', ')}`);
    return out;
  }
  const loadFormMgr = (req) => {
    const { t, role } = loadTable(req, 'manager');
    if (!rbac.can(req.user, PERM.forms)) throw forbidden('Bạn chưa được cấp quyền tạo biểu mẫu công khai');
    return { t, role };
  };
  r.get('/:id/forms', (req, res) => {
    const { t } = loadTable(req, 'manager');
    res.json(db.all('SELECT * FROM tbl_forms WHERE table_id = ? AND deleted_at IS NULL ORDER BY id DESC', t.id).map(formOut));
  });
  r.post('/:id/forms', ah(async (req, res) => {
    const { t } = loadFormMgr(req);
    const d = validate(req.body, formSchema);
    const fields = cleanFormFields(t, d.fields);
    if ((db.value('SELECT COUNT(*) FROM tbl_forms WHERE table_id = ? AND deleted_at IS NULL', t.id) || 0) >= 20) throw badRequest('Mỗi bảng tối đa 20 biểu mẫu');
    const ts = T();
    const id = db.insert('tbl_forms', {
      table_id: t.id, token: crypto.randomBytes(24).toString('base64url'), name: d.name, intro: d.intro || null,
      thanks: d.thanks || null, fields: JSON.stringify(fields), enabled: d.enabled === 0 ? 0 : 1, submissions: 0,
      created_by: req.user.id, created_at: ts, updated_at: ts,
    });
    audit.log(req, 'tables.form.create', 'tables_table', t.id, `Tạo biểu mẫu công khai #${id} cho bảng #${t.id}`);
    res.json({ id, form: formOut(db.get('SELECT * FROM tbl_forms WHERE id = ?', id)) });
  }));
  const loadForm = (req, t) => {
    const f = db.get('SELECT * FROM tbl_forms WHERE id = ? AND table_id = ? AND deleted_at IS NULL', toInt(req.params.fid), t.id);
    if (!f) throw notFound('Không tìm thấy biểu mẫu');
    return f;
  };
  r.put('/:id/forms/:fid', ah(async (req, res) => {
    const { t } = loadFormMgr(req);
    const f = loadForm(req, t);
    const d = validate(req.body, formSchema, { partial: true });
    const upd = { name: d.name, intro: d.intro, thanks: d.thanks, enabled: d.enabled, updated_at: T() };
    if (d.fields) upd.fields = JSON.stringify(cleanFormFields(t, d.fields));
    db.update('tbl_forms', f.id, upd);
    audit.log(req, 'tables.form.update', 'tables_table', t.id, `Sửa biểu mẫu công khai #${f.id} của bảng #${t.id}${d.enabled !== undefined ? (d.enabled ? ' (mở)' : ' (đóng)') : ''}`);
    res.json({ ok: true, form: formOut(db.get('SELECT * FROM tbl_forms WHERE id = ?', f.id)) });
  }));
  r.post('/:id/forms/:fid/token', ah(async (req, res) => {
    const { t } = loadFormMgr(req);
    const f = loadForm(req, t);
    db.update('tbl_forms', f.id, { token: crypto.randomBytes(24).toString('base64url'), updated_at: T() });
    audit.log(req, 'tables.form.token', 'tables_table', t.id, `Đổi đường dẫn biểu mẫu công khai #${f.id} của bảng #${t.id} (đường dẫn cũ hết hiệu lực)`);
    res.json({ ok: true, form: formOut(db.get('SELECT * FROM tbl_forms WHERE id = ?', f.id)) });
  }));
  r.delete('/:id/forms/:fid', ah(async (req, res) => {
    const { t } = loadTable(req, 'manager');
    const f = loadForm(req, t);
    db.run('UPDATE tbl_forms SET deleted_at = ?, enabled = 0 WHERE id = ?', T(), f.id);
    audit.log(req, 'tables.form.delete', 'tables_table', t.id, `Xóa biểu mẫu công khai #${f.id} của bảng #${t.id}`);
    res.json({ ok: true });
  }));
}

module.exports = { buildRoutes };
