'use strict';
/**
 * Sổ tài sản: danh sách/lọc/xuất CSV, ghi tăng, sửa, xóa (ghi nhầm), đổi tình trạng, tài sản của tôi,
 * mã QR & tem tài sản, bảng hao mòn từng tài sản, nhập hàng loạt từ CSV.
 */
const QRCode = require('qrcode');
const { ah, validate, badRequest, forbidden, notFound, toInt, now, today, sendCsv, unaccent } = require('../../core/http');
const {
  STATUS, ON_BOOK, KIND, MOVE_TYPE, MOVE_STATUS, ASSET_SELECT, fmtMoney, addMonths, parseDateLoose, parseMoney, parseCodeInput,
} = require('./service');
const { parseCsv, mapHeaders, TEMPLATE_HEADERS } = require('./csv');

const FIELD_LABEL = {
  code: 'mã', name: 'tên', category_id: 'loại', spec: 'quy cách', serial_no: 'số seri', origin_country: 'nước sản xuất',
  manufacture_year: 'năm sản xuất', purchase_date: 'ngày mua', in_use_date: 'ngày đưa vào sử dụng', original_cost: 'nguyên giá',
  source_id: 'nguồn hình thành', supplier: 'nhà cung cấp', voucher_no: 'số chứng từ', voucher_date: 'ngày chứng từ', warranty_until: 'hạn bảo hành',
  quantity: 'số lượng', unit: 'đơn vị tính', department_id: 'phòng sử dụng', holder_id: 'người sử dụng', location_id: 'địa điểm',
  status: 'tình trạng', depreciation_rate: 'tỷ lệ hao mòn', useful_life_years: 'thời gian sử dụng', opening_depreciation: 'hao mòn lũy kế đầu kỳ',
  opening_year: 'năm số dư', maintenance_months: 'chu kỳ bảo dưỡng', last_maintenance_date: 'ngày bảo dưỡng gần nhất',
  next_maintenance_date: 'hạn bảo dưỡng kế tiếp', photo_file_id: 'ảnh', note: 'ghi chú',
};

const assetSchema = {
  code: { type: 'string', max: 40, pattern: /^[A-Za-z0-9_.\-/]*$/, label: 'Mã tài sản' },
  name: { type: 'string', required: true, max: 300, label: 'Tên tài sản' },
  category_id: { type: 'int', required: true, label: 'Loại tài sản' },
  spec: { type: 'string', max: 2000 }, serial_no: { type: 'string', max: 100 }, origin_country: { type: 'string', max: 100 },
  manufacture_year: { type: 'int', min: 1900, max: 2100, label: 'Năm sản xuất' },
  purchase_date: { type: 'date', label: 'Ngày mua' }, in_use_date: { type: 'date', label: 'Ngày đưa vào sử dụng' },
  original_cost: { type: 'int', min: 0, max: 1e14, label: 'Nguyên giá' },
  source_id: { type: 'int' }, supplier: { type: 'string', max: 200 }, voucher_no: { type: 'string', max: 100 },
  voucher_date: { type: 'date' }, warranty_until: { type: 'date' },
  quantity: { type: 'int', min: 1, max: 1000000, label: 'Số lượng' }, unit: { type: 'string', max: 30 },
  department_id: { type: 'int' }, holder_id: { type: 'int' }, location_id: { type: 'int' },
  status: { type: 'enum', values: ['in_use', 'unused', 'broken', 'pending_disposal'], label: 'Tình trạng' },
  depreciation_rate: { type: 'number', min: 0, max: 100, label: 'Tỷ lệ hao mòn' },
  useful_life_years: { type: 'number', min: 0, max: 200, label: 'Thời gian sử dụng' },
  opening_depreciation: { type: 'int', min: 0, label: 'Hao mòn lũy kế đầu kỳ' },
  opening_year: { type: 'int', min: 1900, max: 2100, label: 'Năm số dư' },
  maintenance_months: { type: 'int', min: 0, max: 120, label: 'Chu kỳ bảo dưỡng' },
  last_maintenance_date: { type: 'date' }, next_maintenance_date: { type: 'date' },
  photo_file_id: { type: 'int' }, note: { type: 'string', max: 2000 },
};

module.exports = function assetRoutes(r, ctx) {
  const { db, audit, notify, files } = ctx;
  const svc = ctx.assetsService;
  const needManage = (req) => { if (!svc.canManage(req.user)) throw forbidden('Chỉ người quản lý tài sản (Phòng HCTH) được thực hiện'); };
  const loadAsset = (req, id = req.params.id) => {
    const a = svc.getAssetFull(toInt(id));
    if (!a) throw notFound('Không tìm thấy tài sản');
    if (!svc.canView(req.user, a)) throw forbidden('Bạn không có quyền xem tài sản này');
    return a;
  };
  const notifyAsset = (a, userIds, title, body, actorId) => notify.send(userIds, {
    type: 'asset', title: `${title}: ${a.code} – ${a.name}`, body, link: `/assets/${a.id}`, entity: 'asset', entityId: a.id, actorId,
  });

  // ------------------------------------------------------------------ Ghi tăng (dùng chung cho API, nhập CSV)
  function prepareAsset(data, cat, { existing } = {}) {
    if (data.holder_id && !db.get(`SELECT 1 FROM users WHERE id = ? AND deleted_at IS NULL`, data.holder_id)) throw badRequest('Người sử dụng không tồn tại');
    if (data.department_id && !db.get('SELECT 1 FROM departments WHERE id = ? AND deleted_at IS NULL', data.department_id)) throw badRequest('Phòng sử dụng không tồn tại');
    if (data.location_id && !db.get('SELECT 1 FROM ast_locations WHERE id = ? AND deleted_at IS NULL', data.location_id)) throw badRequest('Địa điểm không tồn tại');
    if (data.source_id && !db.get('SELECT 1 FROM ast_sources WHERE id = ? AND deleted_at IS NULL', data.source_id)) throw badRequest('Nguồn hình thành không tồn tại');
    const cost = data.original_cost !== undefined ? data.original_cost : (existing ? existing.original_cost : 0);
    const opening = data.opening_depreciation !== undefined ? data.opening_depreciation : (existing ? existing.opening_depreciation : null);
    if (opening && opening > (cost || 0)) throw badRequest('Hao mòn lũy kế đầu kỳ không được lớn hơn nguyên giá');
    const inUse = data.in_use_date !== undefined ? data.in_use_date : existing && existing.in_use_date;
    const purchase = data.purchase_date !== undefined ? data.purchase_date : existing && existing.purchase_date;
    if (inUse && purchase && inUse < purchase) throw badRequest('Ngày đưa vào sử dụng không được trước ngày mua');
    if (cat) data.kind = cat.kind;
    return data;
  }
  function createAsset(user, input, { silent = false } = {}) {
    const data = { ...input };
    const cat = svc.getCategory(data.category_id);
    if (!cat) throw badRequest('Loại tài sản không tồn tại');
    prepareAsset(data, cat);
    if (data.holder_id && !data.department_id) data.department_id = svc.deptOf(data.holder_id);
    if (!data.status) data.status = data.holder_id || data.department_id ? 'in_use' : 'unused';
    if (data.code) {
      data.code = data.code.trim();
      if (db.get('SELECT 1 FROM ast_assets WHERE code = ? AND deleted_at IS NULL', data.code)) throw badRequest(`Mã tài sản ${data.code} đã tồn tại`);
    } else data.code = svc.genAssetCode(cat, data.in_use_date || data.purchase_date);
    if (!data.unit) data.unit = cat.unit || null;
    if (!data.quantity) data.quantity = 1;
    if (data.opening_depreciation && !data.opening_year) data.opening_year = svc.curYear() - 1;
    if (!data.location_id && !data.holder_id && !data.department_id) data.location_id = svc.cfg('store_location_id') || null;
    const months = data.maintenance_months || cat.maintenance_months;
    if (months && !data.next_maintenance_date) {
      const base = data.last_maintenance_date || data.in_use_date || today();
      let k = 1; let next = addMonths(base, months);
      // Chưa có ngày bảo dưỡng gần nhất (VD: chuyển dữ liệu cũ) → lấy kỳ bảo dưỡng sắp tới, không coi là quá hạn ngay
      if (!data.last_maintenance_date) while (next < today() && k < 1200) next = addMonths(base, months * ++k);
      data.next_maintenance_date = next;
    }
    const fileIds = Array.isArray(input.file_ids) ? input.file_ids : [];
    delete data.file_ids;
    const t = now();
    const id = db.insert('ast_assets', { ...data, original_cost: data.original_cost || 0, created_by: user.id, created_at: t, updated_at: t });
    const attachIds = [...fileIds, ...(data.photo_file_id ? [data.photo_file_id] : [])];
    if (attachIds.length) files.attach(user, attachIds, 'asset', id);
    svc.hist(id, user.id, 'create', `ghi tăng tài sản${data.original_cost ? ` — nguyên giá ${fmtMoney(data.original_cost)}` : ''}${data.holder_id ? `, người sử dụng: ${svc.nameOf(data.holder_id)}` : ''}${silent ? ' (nhập từ CSV)' : ''}`);
    return id;
  }
  ctx.assetsService.createAsset = createAsset;

  // ------------------------------------------------------------------ Danh sách
  function listQuery(user, q) {
    const where = ['a.deleted_at IS NULL']; const params = [];
    const vis = svc.visibleWhere(user); where.push(vis.where); params.push(...vis.params);
    if (q.scope === 'mine') { where.push('a.holder_id = ?'); params.push(user.id); }
    if (q.scope === 'dept') {
      const ids = user.managedDeptIds || [];
      if (!ids.length) where.push('0'); else { where.push(`a.department_id IN (${ids.map(() => '?').join(',')})`); params.push(...ids); }
    }
    const st = String(q.status || '');
    if (!st || st === 'active') where.push(`a.status IN (${ON_BOOK.map(() => '?').join(',')})`), params.push(...ON_BOOK);
    else if (st !== 'all') {
      const list = st.split(',').filter((s) => STATUS[s]);
      if (list.length) { where.push(`a.status IN (${list.map(() => '?').join(',')})`); params.push(...list); }
    }
    if (q.kind && KIND[q.kind]) { where.push('a.kind = ?'); params.push(q.kind); }
    for (const [k, col] of [['category_id', 'a.category_id'], ['department_id', 'a.department_id'], ['location_id', 'a.location_id'], ['holder_id', 'a.holder_id'], ['source_id', 'a.source_id']]) {
      if (q[k] === 'none') where.push(`${col} IS NULL`);
      else if (q[k]) { where.push(`${col} = ?`); params.push(toInt(q[k])); }
    }
    if (q.ids) {
      const ids = String(q.ids).split(',').map(toInt).filter(Boolean).slice(0, 2000);
      where.push(ids.length ? `a.id IN (${ids.map(() => '?').join(',')})` : '0'); params.push(...ids);
    }
    if (q.maintenance_due === '1') {
      where.push(`a.next_maintenance_date IS NOT NULL AND a.next_maintenance_date <= ? AND a.status IN ('in_use','unused','broken')`);
      params.push(svc.maintenanceLimit());
    }
    if (q.q) {
      const s = `%${String(q.q).trim()}%`;
      where.push('(a.code LIKE ? OR a.name LIKE ? OR a.serial_no LIKE ? OR a.spec LIKE ? OR a.note LIKE ?)'); params.push(s, s, s, s, s);
    }
    return { where: where.join(' AND '), params };
  }
  const SORTS = { code: 'a.code', name: 'a.name', cost: 'a.original_cost DESC', in_use: 'a.in_use_date DESC', created: 'a.id DESC', dept: 'd.name, a.code' };
  function decorate(rows, year = svc.curYear()) {
    svc.decorateValues(rows, year);
    const due = today();
    for (const a of rows) {
      a.status_label = STATUS[a.status] || a.status; a.kind_label = KIND[a.kind] || a.kind;
      a.maintenance_due = !!(a.next_maintenance_date && a.next_maintenance_date <= due && ON_BOOK.includes(a.status));
    }
    return rows;
  }
  const CSV_COLS = (year) => [
    { label: 'Mã tài sản', key: 'code' }, { label: 'Tên tài sản', key: 'name' }, { label: 'Loại tài sản', key: 'category_name' },
    { label: 'Phân loại', key: 'kind_label' }, { label: 'Quy cách', key: 'spec' }, { label: 'Số seri', key: 'serial_no' },
    { label: 'Nước sản xuất', key: 'origin_country' }, { label: 'Năm sản xuất', key: 'manufacture_year' },
    { label: 'Ngày mua', key: 'purchase_date' }, { label: 'Ngày đưa vào sử dụng', key: 'in_use_date' },
    { label: 'Nguyên giá (đồng)', key: 'original_cost' }, { label: 'Tỷ lệ hao mòn (%/năm)', key: 'rate' },
    { label: `Hao mòn năm ${year} (đồng)`, key: 'amount_year' }, { label: `Hao mòn lũy kế đến 31/12/${year} (đồng)`, key: 'accumulated' },
    { label: `Giá trị còn lại 31/12/${year} (đồng)`, key: 'remaining' }, { label: 'Nguồn hình thành', key: 'source_name' },
    { label: 'Số lượng', key: 'quantity' }, { label: 'Đơn vị tính', key: 'unit' }, { label: 'Phòng sử dụng', key: 'department_name' },
    { label: 'Người sử dụng', key: 'holder_name' }, { label: 'Địa điểm', key: 'location_name' }, { label: 'Tình trạng', key: 'status_label' },
    { label: 'Số chứng từ', key: 'voucher_no' }, { label: 'Bảo dưỡng kế tiếp', key: 'next_maintenance_date' },
    { label: 'Ngày ghi giảm', key: 'decrease_date' }, { label: 'Ghi chú', key: 'note' },
  ];

  r.get('/', (req, res) => {
    const { where, params } = listQuery(req.user, req.query);
    const order = SORTS[req.query.sort] || 'a.code';
    const rows = db.all(`${ASSET_SELECT} WHERE ${where} ORDER BY ${order}`, ...params);
    const year = toInt(req.query.year) || svc.curYear();
    decorate(rows, year);
    if (req.query.format === 'csv') return sendCsv(res, `so-tai-san-${today()}.csv`, CSV_COLS(year), rows);
    const page = Math.max(1, toInt(req.query.page) || 1);
    const size = Math.min(1000, Math.max(1, toInt(req.query.size) || 50));
    const totals = rows.reduce((t, a) => ({ count: t.count + 1, quantity: t.quantity + (a.quantity || 0), original_cost: t.original_cost + (a.original_cost || 0), accumulated: t.accumulated + a.accumulated, remaining: t.remaining + a.remaining }), { count: 0, quantity: 0, original_cost: 0, accumulated: 0, remaining: 0 });
    res.json({ items: rows.slice((page - 1) * size, page * size), total: rows.length, page, size, totals, year });
  });

  /** Tài sản của tôi: đang giữ, chờ xác nhận nhận bàn giao, báo hỏng của tôi, tài sản phòng tôi quản lý. */
  r.get('/mine', (req, res) => {
    const me = req.user;
    const items = decorate(db.all(`${ASSET_SELECT} WHERE a.deleted_at IS NULL AND a.holder_id = ? AND a.status IN (${ON_BOOK.map(() => '?').join(',')}) ORDER BY a.code`, me.id, ...ON_BOOK));
    const pending = db.all(`SELECT m.*, u.full_name AS created_by_name, g.full_name AS giver_name FROM ast_moves m
                            LEFT JOIN users u ON u.id = m.created_by LEFT JOIN users g ON g.id = m.giver_id
                            WHERE m.deleted_at IS NULL AND m.status = 'pending' AND m.type IN ('allocate','transfer') AND m.to_user_id = ? ORDER BY m.id DESC`, me.id);
    for (const m of pending) {
      m.type_label = MOVE_TYPE[m.type];
      m.items = db.all('SELECT a.id, a.code, a.name, i.quantity FROM ast_move_items i JOIN ast_assets a ON a.id = i.asset_id WHERE i.move_id = ?', m.id);
    }
    const reports = db.all(`SELECT m.id, m.code, m.type, m.status, m.report_kind, m.move_date, m.reason, m.decided_note, m.created_at,
                              (SELECT group_concat(a.code, ', ') FROM ast_move_items i JOIN ast_assets a ON a.id = i.asset_id WHERE i.move_id = m.id) AS asset_codes
                            FROM ast_moves m WHERE m.deleted_at IS NULL AND m.type = 'report' AND m.created_by = ? ORDER BY m.id DESC LIMIT 20`, me.id);
    reports.forEach((m) => { m.status_label = MOVE_STATUS[m.status]; });
    let dept = [];
    const ids = me.managedDeptIds || [];
    if (ids.length) {
      dept = decorate(db.all(`${ASSET_SELECT} WHERE a.deleted_at IS NULL AND a.department_id IN (${ids.map(() => '?').join(',')})
                              AND a.status IN (${ON_BOOK.map(() => '?').join(',')}) ORDER BY d.name, a.code LIMIT 2000`, ...ids, ...ON_BOOK));
    }
    res.json({ items, pending, reports, dept, managed_dept_ids: ids });
  });

  /** Tra mã (quét QR / nhập mã) → id tài sản. */
  r.get('/lookup', (req, res) => {
    const p = parseCodeInput(req.query.code);
    let a = null;
    if (p.id) a = svc.getAsset(p.id);
    else if (p.code) a = db.get('SELECT * FROM ast_assets WHERE upper(code) = upper(?) AND deleted_at IS NULL', p.code);
    if (!a) throw notFound(`Không tìm thấy tài sản có mã ${p.code || p.id || ''}`);
    if (!svc.canView(req.user, a)) throw forbidden('Bạn không có quyền xem tài sản này');
    res.json({ id: a.id, code: a.code, name: a.name });
  });

  // ------------------------------------------------------------------ Mã QR & tem
  const baseUrl = (req) => String(svc.cfg('qr_base_url') || `${req.protocol}://${req.get('host')}`).replace(/\/+$/, '');
  const qrContent = (req, a) => `${baseUrl(req)}/#/assets/code/${encodeURIComponent(a.code)}`;
  r.get('/labels', ah(async (req, res) => {
    const { where, params } = listQuery(req.user, { ...req.query, status: req.query.status || (req.query.ids ? 'all' : '') });
    const rows = db.all(`${ASSET_SELECT} WHERE ${where} ORDER BY a.code LIMIT 1000`, ...params);
    const out = [];
    for (const a of rows) {
      const svg = await QRCode.toString(qrContent(req, a), { type: 'svg', margin: 0, errorCorrectionLevel: 'M' });
      out.push({
        id: a.id, code: a.code, name: a.name, category_name: a.category_name, department_name: a.department_name,
        location_name: a.location_name, holder_name: a.holder_name, serial_no: a.serial_no,
        in_use_year: (a.in_use_date || a.purchase_date || '').slice(0, 4), qr: `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`,
      });
    }
    res.json(out);
  }));

  // ------------------------------------------------------------------ Nhập CSV
  r.get('/import/template', (req, res) => {
    needManage(req);
    const cols = TEMPLATE_HEADERS.map(([key, label]) => ({ key, label }));
    const cat = db.get(`SELECT code FROM ast_categories WHERE deleted_at IS NULL AND kind = 'fixed' ORDER BY sort_order LIMIT 1`) || { code: 'CNTT' };
    const dept = db.get(`SELECT code FROM departments WHERE deleted_at IS NULL AND code IS NOT NULL ORDER BY sort_order LIMIT 1`) || { code: 'HCTH' };
    sendCsv(res, 'mau-nhap-tai-san.csv', cols, [
      { code: '', name: 'Máy tính để bàn Dell OptiPlex 7010', category: cat.code, spec: 'Core i5, RAM 16GB, SSD 512GB', serial_no: 'SN123456', origin_country: 'Trung Quốc', manufacture_year: '2024', purchase_date: '15/03/2025', in_use_date: '01/04/2025', original_cost: '18.500.000', source: 'NSNN', quantity: '1', unit: 'bộ', department: dept.code, holder: 'nv01', location: '', status: 'Đang sử dụng', depreciation_rate: '', opening_depreciation: '', opening_year: '', voucher_no: 'HĐ 0001234', supplier: '', maintenance_months: '12', note: 'Để trống Mã tài sản → hệ thống tự sinh' },
      { code: '', name: 'Ghế xoay văn phòng', category: 'CCDC', spec: '', serial_no: '', origin_country: 'Việt Nam', manufacture_year: '', purchase_date: '2024-06-10', in_use_date: '2024-06-10', original_cost: '6000000', source: 'Quỹ phát triển hoạt động sự nghiệp', quantity: '4', unit: 'cái', department: dept.code, holder: '', location: '', status: '', depreciation_rate: '', opening_depreciation: '', opening_year: '', voucher_no: '', supplier: '', maintenance_months: '', note: 'Công cụ dụng cụ: nguyên giá là tổng giá trị của cả số lượng' },
    ]);
  });

  r.post('/import', ah(async (req, res) => {
    needManage(req);
    const csv = String((req.body || {}).csv || '');
    if (!csv.trim()) throw badRequest('Tệp CSV trống');
    const dryRun = !!req.body.dry_run; const createLocations = !!req.body.create_locations; const skipErrors = !!req.body.skip_errors;
    const table = parseCsv(csv);
    if (table.length < 2) throw badRequest('Tệp CSV cần có dòng tiêu đề và ít nhất 1 dòng dữ liệu');
    if (table.length > 5001) throw badRequest('Mỗi lần nhập tối đa 5.000 dòng');
    const { map, unknown } = mapHeaders(table[0]);
    if (!map.includes('name') || !map.includes('category')) throw badRequest('Thiếu cột bắt buộc "Tên tài sản" và/hoặc "Loại tài sản" (xem tệp mẫu)');
    const cats = db.all('SELECT * FROM ast_categories WHERE deleted_at IS NULL');
    const srcs = db.all('SELECT * FROM ast_sources WHERE deleted_at IS NULL');
    const depts = db.all('SELECT id, code, name FROM departments WHERE deleted_at IS NULL');
    const locs = db.all('SELECT id, code, name FROM ast_locations WHERE deleted_at IS NULL');
    const users = db.all(`SELECT id, username, full_name, department_id FROM users WHERE deleted_at IS NULL`);
    const statusList = Object.entries(STATUS).filter(([k]) => ON_BOOK.includes(k)).map(([code, name]) => ({ code, name }));
    const seenCodes = new Set();
    const newLocs = new Map();
    const rows = []; const errors = [];
    table.slice(1).forEach((cells, idx) => {
      const line = idx + 2;
      const raw = {}; map.forEach((f, i) => { if (f) raw[f] = cells[i] !== undefined ? String(cells[i]).trim() : ''; });
      const errs = []; const d = {};
      d.name = raw.name; if (!d.name) errs.push('thiếu tên tài sản');
      const cat = svc.matchLookup(cats, raw.category);
      if (!cat) errs.push(`không tìm thấy loại tài sản "${raw.category || ''}"`); else d.category_id = cat.id;
      if (raw.code) {
        if (!/^[A-Za-z0-9_.\-/]+$/.test(raw.code)) errs.push(`mã "${raw.code}" chỉ được gồm chữ không dấu, số, - _ . /`);
        else if (seenCodes.has(raw.code.toUpperCase())) errs.push(`mã ${raw.code} bị trùng trong tệp`);
        else if (db.get('SELECT 1 FROM ast_assets WHERE upper(code) = upper(?) AND deleted_at IS NULL', raw.code)) errs.push(`mã ${raw.code} đã có trên sổ`);
        d.code = raw.code; seenCodes.add(raw.code.toUpperCase());
      }
      for (const k of ['spec', 'serial_no', 'origin_country', 'unit', 'voucher_no', 'supplier', 'note']) if (raw[k]) d[k] = raw[k].slice(0, 2000);
      for (const k of ['purchase_date', 'in_use_date']) {
        if (!raw[k]) continue;
        const v = parseDateLoose(raw[k]);
        if (v === undefined) errs.push(`ngày không hợp lệ "${raw[k]}" (dùng dd/mm/yyyy hoặc yyyy-mm-dd)`); else d[k] = v;
      }
      if (raw.manufacture_year) { const y = toInt(raw.manufacture_year); if (!y || y < 1900 || y > 2100) errs.push('năm sản xuất không hợp lệ'); else d.manufacture_year = y; }
      if (raw.original_cost) { const v = parseMoney(raw.original_cost); if (v === undefined || v < 0) errs.push(`nguyên giá không hợp lệ "${raw.original_cost}"`); else d.original_cost = v; }
      if (raw.quantity) { const v = toInt(String(raw.quantity).replace(/[.,]/g, '')); if (!v || v < 1) errs.push('số lượng không hợp lệ'); else d.quantity = v; }
      if (raw.depreciation_rate) { const v = Number(String(raw.depreciation_rate).replace('%', '').replace(',', '.')); if (!Number.isFinite(v) || v < 0 || v > 100) errs.push('tỷ lệ hao mòn không hợp lệ'); else d.depreciation_rate = v; }
      if (raw.opening_depreciation) { const v = parseMoney(raw.opening_depreciation); if (v === undefined || v < 0) errs.push('hao mòn lũy kế không hợp lệ'); else d.opening_depreciation = v; }
      if (raw.opening_year) { const y = toInt(raw.opening_year); if (!y || y < 1900 || y > 2100) errs.push('năm số dư hao mòn không hợp lệ'); else d.opening_year = y; }
      if (raw.maintenance_months) { const v = toInt(raw.maintenance_months); if (v === null || v < 0 || v > 120) errs.push('chu kỳ bảo dưỡng không hợp lệ'); else d.maintenance_months = v; }
      if (d.opening_depreciation && d.original_cost !== undefined && d.opening_depreciation > d.original_cost) errs.push('hao mòn lũy kế lớn hơn nguyên giá');
      if (d.in_use_date && d.purchase_date && d.in_use_date < d.purchase_date) errs.push('ngày đưa vào sử dụng trước ngày mua');
      if (raw.source) { const s = svc.matchLookup(srcs, raw.source); if (!s) errs.push(`không tìm thấy nguồn hình thành "${raw.source}"`); else d.source_id = s.id; }
      if (raw.department) { const x = svc.matchLookup(depts, raw.department); if (!x) errs.push(`không tìm thấy phòng "${raw.department}"`); else d.department_id = x.id; }
      if (raw.holder) {
        let u = users.find((x) => x.username.toLowerCase() === raw.holder.toLowerCase());
        if (!u) {
          const same = users.filter((x) => unaccent(x.full_name) === unaccent(raw.holder));
          if (same.length > 1) errs.push(`có ${same.length} người tên "${raw.holder}" — dùng tên đăng nhập`); else u = same[0];
        }
        if (!u && !errs.some((e) => e.includes(raw.holder))) errs.push(`không tìm thấy người sử dụng "${raw.holder}"`);
        if (u) { d.holder_id = u.id; if (!d.department_id) d.department_id = u.department_id || null; }
      }
      if (raw.location) {
        const x = svc.matchLookup(locs, raw.location);
        if (x) d.location_id = x.id;
        else if (createLocations) { newLocs.set(unaccent(raw.location), raw.location); d.__location = raw.location; }
        else errs.push(`không tìm thấy địa điểm "${raw.location}" (chọn "Tự tạo địa điểm" hoặc thêm vào danh mục)`);
      }
      if (raw.status) { const s = svc.matchLookup(statusList, raw.status); if (!s) errs.push(`tình trạng "${raw.status}" không hợp lệ (chỉ nhận tài sản còn trên sổ)`); else d.status = s.code; }
      if (errs.length) errors.push({ line, name: raw.name || '', message: errs.join('; ') });
      else rows.push({ line, data: d });
    });
    const preview = rows.slice(0, 30).map(({ line, data }) => ({
      line, ...data, category_name: (cats.find((c) => c.id === data.category_id) || {}).name,
      department_name: (depts.find((x) => x.id === data.department_id) || {}).name || '', holder_name: (users.find((x) => x.id === data.holder_id) || {}).full_name || '',
      location_name: data.__location || (locs.find((x) => x.id === data.location_id) || {}).name || '',
    }));
    const summary = { total: table.length - 1, valid: rows.length, invalid: errors.length, errors: errors.slice(0, 200), unknown_columns: unknown, new_locations: [...newLocs.values()], preview };
    if (dryRun) return res.json({ dry_run: true, ...summary });
    if (errors.length && !skipErrors) throw badRequest(`Có ${errors.length} dòng lỗi — sửa tệp hoặc chọn "Bỏ qua dòng lỗi"`, summary);
    const created = db.tx(() => {
      const locIds = new Map();
      for (const [k, name] of newLocs) {
        locIds.set(k, db.insert('ast_locations', { name, active: 1, created_by: req.user.id, created_at: now(), updated_at: now() }));
      }
      const ids = [];
      for (const { data } of rows) {
        const d = { ...data };
        if (d.__location) { d.location_id = locIds.get(unaccent(d.__location)); delete d.__location; }
        ids.push(createAsset(req.user, d, { silent: true }));
      }
      return ids;
    });
    audit.log(req, 'asset.import', 'asset', null, `Nhập ${created.length} tài sản từ CSV${errors.length ? ` (bỏ qua ${errors.length} dòng lỗi)` : ''}`, { count: created.length, new_locations: [...newLocs.values()] });
    res.json({ imported: created.length, ids: created, ...summary });
  }));

  // ------------------------------------------------------------------ Ghi tăng
  r.post('/', ah(async (req, res) => {
    needManage(req);
    const data = validate(req.body, assetSchema);
    data.file_ids = Array.isArray(req.body.file_ids) ? req.body.file_ids : [];
    const id = db.tx(() => createAsset(req.user, data));
    const a = svc.getAssetFull(id);
    audit.log(req, 'asset.create', 'asset', id, `Ghi tăng tài sản ${a.code} – ${a.name}`, { original_cost: a.original_cost, category_id: a.category_id });
    if (a.holder_id) notifyAsset(a, [a.holder_id], 'Bạn được ghi nhận là người sử dụng tài sản', `Phòng HCTH ghi tăng tài sản và giao bạn sử dụng`, req.user.id);
    const threshold = Number(svc.cfg('fixed_threshold')) || 0;
    const warning = a.kind === 'fixed' && threshold && a.original_cost < threshold
      ? `Lưu ý: nguyên giá ${fmtMoney(a.original_cost)} thấp hơn ngưỡng tài sản cố định ${fmtMoney(threshold)} — kiểm tra lại loại tài sản (có thể là công cụ, dụng cụ)` : null;
    res.json({ id, code: a.code, warning });
  }));

  // ------------------------------------------------------------------ Chi tiết
  r.get('/:id', (req, res) => {
    const a = loadAsset(req);
    const s = svc.fullSchedule(a);
    const cur = svc.schedule(a, svc.curYear(), svc.loadClosed([a.id]));
    a.status_label = STATUS[a.status]; a.kind_label = KIND[a.kind];
    a.depreciation = { rate: s.rate, annual: s.annual, rows: s.rows, start_year: s.start_year, end_year: s.end_year, opening: s.opening || null };
    a.accumulated = cur.accumulated; a.remaining = cur.remaining; a.amount_year = cur.amount_year; a.value_year = svc.curYear();
    a.history = db.all(`SELECT h.*, u.full_name AS user_name, m.code AS move_code FROM ast_history h LEFT JOIN users u ON u.id = h.user_id
                        LEFT JOIN ast_moves m ON m.id = h.move_id WHERE h.asset_id = ? ORDER BY h.id DESC`, a.id);
    a.moves = db.all(`SELECT m.id, m.code, m.type, m.status, m.move_date, m.report_kind, m.repair_kind, m.cost, m.vendor, m.reason, m.created_at,
                        m.to_user_id, tu.full_name AS to_user_name, td.name AS to_dept_name, i.before_status, i.after_status, i.from_holder_id, fu.full_name AS from_holder_name
                      FROM ast_move_items i JOIN ast_moves m ON m.id = i.move_id
                      LEFT JOIN users tu ON tu.id = m.to_user_id LEFT JOIN departments td ON td.id = m.to_dept_id LEFT JOIN users fu ON fu.id = i.from_holder_id
                      WHERE i.asset_id = ? AND m.deleted_at IS NULL ORDER BY m.id DESC`, a.id);
    a.moves.forEach((m) => { m.type_label = MOVE_TYPE[m.type]; m.status_label = MOVE_STATUS[m.status]; });
    a.repair_total = a.moves.filter((m) => m.type === 'repair' && m.status === 'done').reduce((t, m) => t + (m.cost || 0), 0);
    a.audits = db.all(`SELECT au.id, au.code, au.name, au.audit_date, au.status, it.result FROM ast_audit_items it JOIN ast_audits au ON au.id = it.audit_id
                       WHERE it.asset_id = ? AND au.deleted_at IS NULL ORDER BY au.id DESC LIMIT 20`, a.id);
    a.pending_move = a.pending_move_id ? db.get('SELECT id, code, type, to_user_id, status FROM ast_moves WHERE id = ?', a.pending_move_id) : null;
    a.pending_report = db.get(`SELECT m.id, m.code, m.report_kind FROM ast_moves m JOIN ast_move_items i ON i.move_id = m.id
                               WHERE i.asset_id = ? AND m.type = 'report' AND m.status = 'pending' AND m.deleted_at IS NULL LIMIT 1`, a.id) || null;
    a.qr_content = qrContent(req, a);
    a.maint_months_effective = svc.maintMonths(a);
    const threshold = Number(svc.cfg('fixed_threshold')) || 0;
    a.threshold_warning = a.kind === 'fixed' && threshold && a.original_cost < threshold ? `Nguyên giá thấp hơn ngưỡng tài sản cố định (${fmtMoney(threshold)})` : null;
    const manage = svc.canManage(req.user);
    a.perm = {
      manage,
      report: ON_BOOK.includes(a.status) && !a.pending_report && svc.canReportBroken(req.user, a),
      confirm: !!(a.pending_move && a.pending_move.to_user_id === req.user.id),
      comment: true,
    };
    res.json(a);
  });

  // ------------------------------------------------------------------ Giá trị trường tùy biến
  const customOf = (assetId) => db.all(`SELECT f.id, f.label, f.type, f.options, f.required, v.value FROM ast_custom_fields f
                                        LEFT JOIN ast_custom_values v ON v.field_id = f.id AND v.asset_id = ?
                                        WHERE f.deleted_at IS NULL ORDER BY f.sort_order, f.id`, assetId)
    .map((f) => ({ ...f, options: JSON.parse(f.options || '[]'), required: !!f.required }));
  const customValue = (f, raw) => {
    const s = raw === null || raw === undefined ? '' : String(raw).trim();
    if (!s) {
      if (f.required) throw badRequest(`${f.label} là bắt buộc`);
      return null;
    }
    const invalid = () => badRequest(`${f.label} không hợp lệ`);
    if (f.type === 'number') { if (!/^-?\d+(\.\d+)?$/.test(s)) throw invalid(); return s; }
    if (f.type === 'date') { if (!/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(s)) throw invalid(); return s; }
    if (f.type === 'select') { if (!f.options.includes(s)) throw invalid(); return s; }
    if (f.type === 'bool') { if (!['true', 'false', '1', '0'].includes(s)) throw invalid(); return s === 'true' || s === '1' ? '1' : '0'; }
    if (s.length > 1000) throw invalid();
    return s;
  };
  r.get('/:id/custom', (req, res) => res.json({ fields: customOf(loadAsset(req).id) }));
  r.put('/:id/custom', ah(async (req, res) => {
    needManage(req);
    const a = loadAsset(req);
    const values = req.body && req.body.values;
    if (!values || typeof values !== 'object' || Array.isArray(values)) throw badRequest('Thiếu giá trị cần lưu');
    const fields = customOf(a.id);
    const changes = Object.entries(values).map(([k, raw]) => {
      const f = fields.find((x) => String(x.id) === k);
      if (!f) throw badRequest('Trường tùy biến không tồn tại');
      return [f, customValue(f, raw)];
    });
    db.tx(() => {
      for (const [f, v] of changes) {
        if (v === null) db.run('DELETE FROM ast_custom_values WHERE asset_id = ? AND field_id = ?', a.id, f.id);
        else db.run(`INSERT INTO ast_custom_values (asset_id, field_id, value, updated_at) VALUES (?, ?, ?, ?)
                     ON CONFLICT(asset_id, field_id) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`, a.id, f.id, v, now());
      }
    });
    if (changes.length) audit.log(req, 'asset.update', 'asset', a.id, `Sửa trường tùy biến: ${changes.map(([f]) => f.label).join(', ')}`);
    res.json({ ok: true });
  }));

  r.get('/:id/qr', ah(async (req, res) => {
    const a = loadAsset(req);
    const content = qrContent(req, a);
    if (req.query.format === 'png') {
      const width = Math.min(1200, Math.max(120, toInt(req.query.size) || 360));
      const buf = await QRCode.toBuffer(content, { type: 'png', margin: 1, width, errorCorrectionLevel: 'M' });
      res.setHeader('Content-Type', 'image/png');
      res.setHeader('Content-Disposition', `inline; filename="QR-${encodeURIComponent(a.code)}.png"`);
      return res.send(buf);
    }
    const svg = await QRCode.toString(content, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' });
    res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
    res.setHeader('Content-Disposition', `inline; filename="QR-${encodeURIComponent(a.code)}.svg"`);
    res.send(svg);
  }));

  r.get('/:id/depreciation', (req, res) => {
    const a = loadAsset(req);
    const s = svc.fullSchedule(a);
    if (req.query.format === 'csv') {
      return sendCsv(res, `hao-mon-${a.code}.csv`, [
        { label: 'Năm', key: 'year' }, { label: 'Hao mòn năm (đồng)', key: 'amount' }, { label: 'Hao mòn lũy kế (đồng)', key: 'accumulated' },
        { label: 'Giá trị còn lại (đồng)', key: 'remaining' }, { label: 'Đã chốt', value: (x) => (x.closed ? 'Có' : '') },
      ], s.rows);
    }
    res.json({ code: a.code, name: a.name, original_cost: a.original_cost, ...s });
  });

  // ------------------------------------------------------------------ Sửa / đổi tình trạng / xóa
  r.put('/:id', ah(async (req, res) => {
    needManage(req);
    const a = loadAsset(req);
    const data = validate(req.body, assetSchema, { partial: true });
    // Ô bỏ trống trên biểu mẫu sửa → giữ nguyên các cột bắt buộc
    for (const k of ['status', 'quantity', 'original_cost', 'category_id', 'name']) if (data[k] === null) delete data[k];
    const locked = ['disposed', 'lost'].includes(a.status);
    for (const k of ['status', 'holder_id', 'department_id', 'location_id']) {
      if (data[k] !== undefined && data[k] !== a[k]) {
        if (locked) throw badRequest('Tài sản đã ghi giảm (thanh lý/mất) — không thể đổi tình trạng, người/phòng sử dụng');
        if (a.pending_move_id) throw badRequest('Tài sản đang có biên bản chờ người nhận xác nhận — xử lý biên bản trước');
      }
    }
    if (data.status && a.status === 'repairing') throw badRequest('Tài sản đang sửa chữa — hoàn thành phiếu sửa chữa để đổi tình trạng');
    let cat = null;
    if (data.category_id && data.category_id !== a.category_id) { cat = svc.getCategory(data.category_id); if (!cat) throw badRequest('Loại tài sản không tồn tại'); }
    prepareAsset(data, cat, { existing: a });
    if (data.code !== undefined) {
      if (!data.code) delete data.code;
      else if (data.code !== a.code && db.get('SELECT 1 FROM ast_assets WHERE code = ? AND deleted_at IS NULL AND id <> ?', data.code, a.id)) throw badRequest(`Mã tài sản ${data.code} đã tồn tại`);
    }
    if (data.holder_id && data.holder_id !== a.holder_id && data.department_id === undefined) data.department_id = svc.deptOf(data.holder_id);
    const changes = [];
    const upd = {};
    for (const [k, v] of Object.entries(data)) {
      if (k === 'kind') { if (v !== a.kind) upd.kind = v; continue; }
      if ((v ?? null) !== (a[k] ?? null)) { upd[k] = v; changes.push(FIELD_LABEL[k] || k); }
    }
    if (!Object.keys(upd).length) return res.json({ ok: true, changed: [] });
    db.tx(() => {
      db.update('ast_assets', a.id, { ...upd, updated_at: now() });
      if (upd.photo_file_id) files.attach(req.user, [upd.photo_file_id], 'asset', a.id);
      svc.hist(a.id, req.user.id, 'update', `điều chỉnh thông tin: ${changes.join(', ')}`);
    });
    if (upd.holder_id !== undefined) {
      if (upd.holder_id) notifyAsset(a, [upd.holder_id], 'Bạn được ghi nhận là người sử dụng tài sản', 'Điều chỉnh thông tin trên sổ tài sản', req.user.id);
      if (a.holder_id) notifyAsset(a, [a.holder_id], 'Bạn không còn là người sử dụng tài sản', 'Điều chỉnh thông tin trên sổ tài sản', req.user.id);
    }
    audit.log(req, 'asset.update', 'asset', a.id, `Sửa tài sản ${a.code}: ${changes.join(', ')}`, upd);
    res.json({ ok: true, changed: changes });
  }));

  r.post('/:id/status', ah(async (req, res) => {
    needManage(req);
    const a = loadAsset(req);
    const { status, note } = validate(req.body, {
      status: { type: 'enum', values: ['in_use', 'unused', 'broken', 'pending_disposal'], required: true, label: 'Tình trạng' },
      note: { type: 'string', max: 1000 },
    });
    if (!ON_BOOK.includes(a.status)) throw badRequest('Tài sản đã ghi giảm');
    if (a.status === 'repairing') throw badRequest('Tài sản đang sửa chữa — hoàn thành phiếu sửa chữa để đổi tình trạng');
    if (status === a.status) return res.json({ ok: true });
    db.tx(() => {
      db.update('ast_assets', a.id, { status, updated_at: now() });
      svc.hist(a.id, req.user.id, 'status', `đổi tình trạng: ${STATUS[a.status]} → ${STATUS[status]}${note ? ` (${note})` : ''}`);
    });
    if (a.holder_id) notifyAsset(a, [a.holder_id], `Tài sản chuyển sang "${STATUS[status]}"`, note || null, req.user.id);
    audit.log(req, 'asset.status', 'asset', a.id, `Đổi tình trạng ${a.code}: ${STATUS[a.status]} → ${STATUS[status]}`, { note });
    res.json({ ok: true });
  }));

  r.delete('/:id', ah(async (req, res) => {
    needManage(req);
    const a = loadAsset(req);
    if (db.value('SELECT COUNT(*) FROM ast_move_items i JOIN ast_moves m ON m.id = i.move_id WHERE i.asset_id = ? AND m.deleted_at IS NULL', a.id)) {
      throw badRequest('Tài sản đã phát sinh biến động — không xóa được. Dùng nghiệp vụ Thanh lý hoặc Báo mất để ghi giảm.');
    }
    if (db.value('SELECT COUNT(*) FROM ast_depreciation WHERE asset_id = ?', a.id)) throw badRequest('Tài sản đã có số hao mòn được chốt — không xóa được');
    db.tx(() => {
      db.update('ast_assets', a.id, { deleted_at: now() });
      db.run('DELETE FROM ast_audit_items WHERE asset_id = ? AND audit_id IN (SELECT id FROM ast_audits WHERE status = ?)', a.id, 'open');
      svc.hist(a.id, req.user.id, 'delete', 'xóa tài sản (ghi nhầm)');
    });
    audit.log(req, 'asset.delete', 'asset', a.id, `Xóa tài sản ghi nhầm ${a.code} – ${a.name}`);
    res.json({ ok: true });
  }));
};
