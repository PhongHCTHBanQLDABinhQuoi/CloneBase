'use strict';
/**
 * Danh mục: loại tài sản (thời gian sử dụng, tỷ lệ hao mòn), địa điểm/phòng, nguồn hình thành; cấu hình module.
 */
const { ah, validate, badRequest, forbidden, notFound, toInt, now } = require('../../core/http');
const { STATUS, KIND, MOVE_TYPE, MOVE_STATUS, AUDIT_RESULT, FIRST_YEAR_RULES, DEFAULTS } = require('./service');

module.exports = function catalogRoutes(r, ctx) {
  const { db, audit, settings } = ctx;
  const svc = ctx.assetsService;
  const needManage = (req) => { if (!svc.canManage(req.user)) throw forbidden('Chỉ người quản lý tài sản (Phòng HCTH) được thực hiện'); };

  const listCategories = (all) => db.all(`SELECT c.*, (SELECT COUNT(*) FROM ast_assets a WHERE a.category_id = c.id AND a.deleted_at IS NULL) AS asset_count
                                         FROM ast_categories c WHERE c.deleted_at IS NULL ${all ? '' : 'AND c.active = 1'} ORDER BY c.sort_order, c.name`);
  const listLocations = (all) => db.all(`SELECT l.*, d.name AS department_name, (SELECT COUNT(*) FROM ast_assets a WHERE a.location_id = l.id AND a.deleted_at IS NULL) AS asset_count
                                        FROM ast_locations l LEFT JOIN departments d ON d.id = l.department_id
                                        WHERE l.deleted_at IS NULL ${all ? '' : 'AND l.active = 1'} ORDER BY l.sort_order, l.name`);
  const listSources = (all) => db.all(`SELECT s.*, (SELECT COUNT(*) FROM ast_assets a WHERE a.source_id = s.id AND a.deleted_at IS NULL) AS asset_count
                                      FROM ast_sources s WHERE s.deleted_at IS NULL ${all ? '' : 'AND s.active = 1'} ORDER BY s.sort_order, s.name`);
  const getSettings = () => Object.fromEntries(Object.keys(DEFAULTS).map((k) => [k, svc.cfg(k)]));

  /** Thông tin dùng chung cho giao diện. */
  r.get('/meta', (req, res) => {
    const s = svc.scopeOf(req.user);
    const all = req.query.all === '1' && s.manage;
    res.json({
      status: STATUS, kind: KIND, moveType: MOVE_TYPE, moveStatus: MOVE_STATUS, auditResult: AUDIT_RESULT, firstYearRules: FIRST_YEAR_RULES,
      categories: listCategories(all), locations: listLocations(all), sources: listSources(all),
      settings: getSettings(),
      perm: { manage: !!s.manage, all: !!s.all, deptIds: s.deptIds || [], report: svc.canReport(req.user) },
      audit_member: db.value(`SELECT COUNT(*) FROM ast_audits au WHERE au.deleted_at IS NULL AND (au.leader_id = ? OR EXISTS (SELECT 1 FROM ast_audit_members m WHERE m.audit_id = au.id AND m.user_id = ?))`, req.user.id, req.user.id),
      year: svc.curYear(),
    });
  });

  // ------------------------------------------------------------------ Loại tài sản
  const catSchema = {
    code: { type: 'string', required: true, max: 20, pattern: /^[A-Za-z0-9_.-]+$/, label: 'Mã loại' },
    name: { type: 'string', required: true, max: 200, label: 'Tên loại tài sản' },
    kind: { type: 'enum', values: Object.keys(KIND), required: true, label: 'Phân loại' },
    code_prefix: { type: 'string', max: 20, pattern: /^[A-Za-z0-9_.-]*$/, label: 'Tiền tố mã' },
    useful_life_years: { type: 'number', min: 0, max: 200, label: 'Thời gian sử dụng' },
    depreciation_rate: { type: 'number', min: 0, max: 100, label: 'Tỷ lệ hao mòn' },
    maintenance_months: { type: 'int', min: 0, max: 120, label: 'Chu kỳ bảo dưỡng' },
    unit: { type: 'string', max: 30 }, description: { type: 'string', max: 2000 },
    sort_order: { type: 'int' }, active: { type: 'bool' },
  };
  function normCat(data) {
    // Chỉ nhập thời gian sử dụng → tự tính tỷ lệ = 100 / số năm (làm tròn 2 chữ số)
    if (data.useful_life_years && (data.depreciation_rate === undefined || data.depreciation_rate === null)) {
      data.depreciation_rate = Math.round((100 / data.useful_life_years) * 100) / 100;
    }
    if (data.code) data.code = data.code.toUpperCase();
    if (data.code_prefix) data.code_prefix = data.code_prefix.toUpperCase();
    return data;
  }
  r.get('/categories', (req, res) => res.json(listCategories(req.query.all === '1')));
  r.post('/categories', ah(async (req, res) => {
    needManage(req);
    const data = normCat(validate(req.body, catSchema));
    if (db.get('SELECT 1 FROM ast_categories WHERE code = ? AND deleted_at IS NULL', data.code)) throw badRequest(`Mã loại ${data.code} đã tồn tại`);
    const id = db.insert('ast_categories', { ...data, active: data.active === 0 ? 0 : 1, created_by: req.user.id, created_at: now(), updated_at: now() });
    audit.log(req, 'asset_category.create', 'asset_category', id, `Thêm loại tài sản ${data.name}`, data);
    res.json({ id });
  }));
  r.put('/categories/:cid', ah(async (req, res) => {
    needManage(req);
    const c = svc.getCategory(toInt(req.params.cid));
    if (!c) throw notFound('Không tìm thấy loại tài sản');
    const data = normCat(validate(req.body, catSchema, { partial: true }));
    if (data.code && data.code !== c.code && db.get('SELECT 1 FROM ast_categories WHERE code = ? AND deleted_at IS NULL AND id <> ?', data.code, c.id)) throw badRequest(`Mã loại ${data.code} đã tồn tại`);
    db.tx(() => {
      db.update('ast_categories', c.id, { ...data, updated_at: now() });
      // Đổi phân loại TSCĐ/CCDC → cập nhật các tài sản thuộc loại
      if (data.kind && data.kind !== c.kind) db.run('UPDATE ast_assets SET kind = ?, updated_at = ? WHERE category_id = ?', data.kind, now(), c.id);
    });
    audit.log(req, 'asset_category.update', 'asset_category', c.id, `Cập nhật loại tài sản ${c.name}`, data);
    res.json({ ok: true });
  }));
  r.delete('/categories/:cid', ah(async (req, res) => {
    needManage(req);
    const c = svc.getCategory(toInt(req.params.cid));
    if (!c) throw notFound();
    if (db.value('SELECT COUNT(*) FROM ast_assets WHERE category_id = ? AND deleted_at IS NULL', c.id)) throw badRequest('Loại này đang có tài sản — chỉ có thể ngừng sử dụng (bỏ chọn "Đang dùng")');
    db.update('ast_categories', c.id, { deleted_at: now() });
    audit.log(req, 'asset_category.delete', 'asset_category', c.id, `Xóa loại tài sản ${c.name}`);
    res.json({ ok: true });
  }));

  // ------------------------------------------------------------------ Địa điểm / phòng
  const locSchema = {
    name: { type: 'string', required: true, max: 200, label: 'Tên địa điểm' }, code: { type: 'string', max: 30 },
    department_id: { type: 'int' }, is_store: { type: 'bool' }, description: { type: 'string', max: 1000 },
    sort_order: { type: 'int' }, active: { type: 'bool' },
  };
  r.get('/locations', (req, res) => res.json(listLocations(req.query.all === '1')));
  r.post('/locations', ah(async (req, res) => {
    needManage(req);
    const data = validate(req.body, locSchema);
    const id = db.insert('ast_locations', { ...data, active: data.active === 0 ? 0 : 1, created_by: req.user.id, created_at: now(), updated_at: now() });
    audit.log(req, 'asset_location.create', 'asset_location', id, `Thêm địa điểm ${data.name}`);
    res.json({ id });
  }));
  r.put('/locations/:lid', ah(async (req, res) => {
    needManage(req);
    const l = db.get('SELECT * FROM ast_locations WHERE id = ? AND deleted_at IS NULL', toInt(req.params.lid));
    if (!l) throw notFound('Không tìm thấy địa điểm');
    const data = validate(req.body, locSchema, { partial: true });
    db.update('ast_locations', l.id, { ...data, updated_at: now() });
    audit.log(req, 'asset_location.update', 'asset_location', l.id, `Cập nhật địa điểm ${l.name}`, data);
    res.json({ ok: true });
  }));
  // ------------------------------------------------------------------ Trường tùy biến (định nghĩa)
  const CF_TYPES = ['text', 'number', 'date', 'select', 'bool'];
  const cfList = () => db.all('SELECT id, label, type, options, required, sort_order FROM ast_custom_fields WHERE deleted_at IS NULL ORDER BY sort_order, id')
    .map((f) => ({ ...f, options: JSON.parse(f.options || '[]'), required: !!f.required }));
  const cfInput = (body, exceptId = 0) => {
    const b = body || {};
    const label = String(b.label ?? '').trim();
    if (!label || label.length > 100) throw badRequest('Tên trường là bắt buộc, tối đa 100 ký tự');
    const type = b.type ?? 'text';
    if (!CF_TYPES.includes(type)) throw badRequest('Kiểu trường không hợp lệ');
    const options = type === 'select' && Array.isArray(b.options) ? [...new Set(b.options.map((x) => String(x).trim()).filter(Boolean))] : [];
    if (type === 'select' && (!options.length || options.length > 50 || options.some((x) => x.length > 100))) throw badRequest('Danh sách chọn cần 1–50 mục, mỗi mục tối đa 100 ký tự');
    if (cfList().some((f) => f.id !== exceptId && f.label.toLowerCase() === label.toLowerCase())) throw badRequest('Đã có trường cùng tên');
    return { label, type, options: JSON.stringify(options), required: b.required ? 1 : 0, sort_order: Number.isInteger(b.sort_order) ? b.sort_order : 0 };
  };
  const cfId = (req) => {
    const id = toInt(req.params.fid);
    if (!db.get('SELECT 1 FROM ast_custom_fields WHERE id = ? AND deleted_at IS NULL', id)) throw notFound('Không tìm thấy trường');
    return id;
  };
  r.get('/custom-fields', (req, res) => res.json(cfList()));
  r.post('/custom-fields', ah(async (req, res) => {
    needManage(req);
    const d = cfInput(req.body);
    const id = db.insert('ast_custom_fields', { ...d, created_by: req.user.id, created_at: now(), updated_at: now() });
    audit.log(req, 'asset.field.create', 'asset_field', id, `Thêm trường tùy biến tài sản: ${d.label}`);
    res.json({ id });
  }));
  r.put('/custom-fields/:fid', ah(async (req, res) => {
    needManage(req);
    const id = cfId(req);
    const d = cfInput(req.body, id);
    db.update('ast_custom_fields', id, { ...d, updated_at: now() });
    audit.log(req, 'asset.field.update', 'asset_field', id, `Sửa trường tùy biến tài sản: ${d.label}`);
    res.json({ ok: true });
  }));
  r.delete('/custom-fields/:fid', ah(async (req, res) => {
    needManage(req);
    const id = cfId(req);
    db.update('ast_custom_fields', id, { deleted_at: now() });
    audit.log(req, 'asset.field.delete', 'asset_field', id, 'Xóa trường tùy biến tài sản');
    res.json({ ok: true });
  }));

  r.delete('/locations/:lid', ah(async (req, res) => {
    needManage(req);
    const l = db.get('SELECT * FROM ast_locations WHERE id = ? AND deleted_at IS NULL', toInt(req.params.lid));
    if (!l) throw notFound();
    if (db.value('SELECT COUNT(*) FROM ast_assets WHERE location_id = ? AND deleted_at IS NULL', l.id)) throw badRequest('Địa điểm đang có tài sản — chỉ có thể ngừng sử dụng');
    db.update('ast_locations', l.id, { deleted_at: now() });
    audit.log(req, 'asset_location.delete', 'asset_location', l.id, `Xóa địa điểm ${l.name}`);
    res.json({ ok: true });
  }));

  // ------------------------------------------------------------------ Nguồn hình thành
  const srcSchema = {
    code: { type: 'string', required: true, max: 20, label: 'Mã nguồn' }, name: { type: 'string', required: true, max: 200, label: 'Tên nguồn' },
    description: { type: 'string', max: 1000 }, sort_order: { type: 'int' }, active: { type: 'bool' },
  };
  r.get('/sources', (req, res) => res.json(listSources(req.query.all === '1')));
  r.post('/sources', ah(async (req, res) => {
    needManage(req);
    const data = validate(req.body, srcSchema);
    const id = db.insert('ast_sources', { ...data, active: data.active === 0 ? 0 : 1, created_by: req.user.id, created_at: now(), updated_at: now() });
    audit.log(req, 'asset_source.create', 'asset_source', id, `Thêm nguồn hình thành ${data.name}`);
    res.json({ id });
  }));
  r.put('/sources/:sid', ah(async (req, res) => {
    needManage(req);
    const s = db.get('SELECT * FROM ast_sources WHERE id = ? AND deleted_at IS NULL', toInt(req.params.sid));
    if (!s) throw notFound('Không tìm thấy nguồn hình thành');
    const data = validate(req.body, srcSchema, { partial: true });
    db.update('ast_sources', s.id, { ...data, updated_at: now() });
    audit.log(req, 'asset_source.update', 'asset_source', s.id, `Cập nhật nguồn ${s.name}`, data);
    res.json({ ok: true });
  }));
  r.delete('/sources/:sid', ah(async (req, res) => {
    needManage(req);
    const s = db.get('SELECT * FROM ast_sources WHERE id = ? AND deleted_at IS NULL', toInt(req.params.sid));
    if (!s) throw notFound();
    if (db.value('SELECT COUNT(*) FROM ast_assets WHERE source_id = ? AND deleted_at IS NULL', s.id)) throw badRequest('Nguồn đang được dùng — chỉ có thể ngừng sử dụng');
    db.update('ast_sources', s.id, { deleted_at: now() });
    audit.log(req, 'asset_source.delete', 'asset_source', s.id, `Xóa nguồn ${s.name}`);
    res.json({ ok: true });
  }));

  // ------------------------------------------------------------------ Cấu hình
  r.get('/settings', (req, res) => res.json(getSettings()));
  r.put('/settings', ah(async (req, res) => {
    needManage(req);
    const data = validate(req.body, {
      code_pattern: { type: 'string', max: 60, label: 'Mẫu mã tài sản' },
      first_year_rule: { type: 'enum', values: Object.keys(FIRST_YEAR_RULES), label: 'Quy tắc năm đầu' },
      fixed_threshold: { type: 'int', min: 0, label: 'Ngưỡng nguyên giá TSCĐ' },
      maintenance_remind_days: { type: 'int', min: 0, max: 90, label: 'Số ngày nhắc bảo dưỡng' },
      store_location_id: { type: 'int' },
      qr_base_url: { type: 'string', max: 200, label: 'Địa chỉ hệ thống in trên mã QR' },
      place_name: { type: 'string', max: 100, label: 'Địa danh ghi trên biên bản' },
    }, { partial: true });
    if (data.code_pattern !== undefined && data.code_pattern && !/\{seq(:\d+)?\}/.test(data.code_pattern)) throw badRequest('Mẫu mã phải có {seq} hoặc {seq:N} (số thứ tự)');
    if (data.code_pattern && /[^A-Za-z0-9_.\-{}:/]/.test(data.code_pattern)) throw badRequest('Mẫu mã chỉ gồm chữ không dấu, số, dấu - _ . / và các biến {prefix} {yyyy} {yy} {seq:N}');
    if (data.qr_base_url && !/^https?:\/\/[^\s"'<>]+$/.test(data.qr_base_url)) throw badRequest('Địa chỉ hệ thống phải bắt đầu bằng http:// hoặc https://');
    for (const [k, v] of Object.entries(data)) settings.set(`assets.${k}`, v === '' ? null : v, req.user.id);
    audit.log(req, 'asset_settings.update', 'asset_settings', null, 'Cập nhật cấu hình tài sản', data);
    res.json(getSettings());
  }));
};
