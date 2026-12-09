'use strict';
/**
 * API lựa chọn nhà thầu và hợp đồng: kế hoạch lựa chọn nhà thầu (gói thầu, kết quả), danh mục nhà thầu dùng chung và
 * đánh giá thực hiện, hợp đồng (phụ lục điều chỉnh, bảo lãnh, nghiệm thu, bảo hành).
 */
const { ah, validate, badRequest, forbidden, notFound, conflict, toInt, now, today } = require('../../core/http');
const C = require('./catalogs');

const MONEY = { type: 'int', min: 0, max: 1e15 };

function procureRoutes(r, ctx, svc) {
  const { db, audit } = ctx;
  const need = (ok, msg) => { if (!ok) throw forbidden(msg); };
  const idOf = (v, label) => { const n = toInt(v); if (!n || n < 1) throw notFound(`Không tìm thấy ${label}`); return n; };
  const projectOr404 = (id) => { const p = svc.getProject(id); if (!p) throw badRequest('Dự án không tồn tại'); return p; };
  const dropMoney = (user, data, keys) => { if (!svc.canValues(user)) keys.forEach((k) => delete data[k]); return data; };

  // ================================================================== GÓI THẦU (kế hoạch lựa chọn nhà thầu)
  const pkgSchema = {
    project_id: { type: 'int', required: true, label: 'Dự án' },
    name: { type: 'string', required: true, max: 500, label: 'Tên gói thầu' },
    field: { type: 'string', max: 30, label: 'Lĩnh vực' },
    price: { ...MONEY, label: 'Giá gói thầu' },
    funding_source: { type: 'string', max: 30, label: 'Nguồn vốn' },
    selection_method: { type: 'string', max: 30, label: 'Hình thức lựa chọn nhà thầu' },
    procurement_mode: { type: 'string', max: 30, label: 'Phương thức lựa chọn nhà thầu' },
    online: { type: 'bool' },
    org_time: { type: 'string', max: 120, label: 'Thời gian tổ chức lựa chọn nhà thầu' },
    contract_type: { type: 'string', max: 30, label: 'Loại hợp đồng' },
    duration: { type: 'string', max: 120, label: 'Thời gian thực hiện hợp đồng' },
    plan_decision_no: { type: 'string', max: 100, label: 'Số QĐ phê duyệt KHLCNT' },
    plan_decision_date: { type: 'date', label: 'Ngày QĐ phê duyệt KHLCNT' },
    status: { type: 'enum', values: Object.keys(C.PACKAGE_STATUS), label: 'Trạng thái' },
    note: { type: 'string', max: 2000, label: 'Ghi chú' },
  };
  function decoratePkg(g, user) {
    const k = g.contractor_id ? db.get('SELECT name FROM ipm_contractors WHERE id = ?', g.contractor_id) : null;
    const p = db.get('SELECT code, name FROM ipm_projects WHERE id = ?', g.project_id);
    return svc.stripValues({
      ...g, contractor_name: k ? k.name : null, project_code: p ? p.code : '', project_name: p ? p.name : '',
      field_name: svc.cat.nameOf('package_fields', g.field), source_name: svc.cat.nameOf('funding_sources', g.funding_source),
      method_name: svc.cat.nameOf('selection_methods', g.selection_method), mode_name: svc.cat.nameOf('procurement_modes', g.procurement_mode),
      contract_type_name: svc.cat.nameOf('contract_types', g.contract_type), status_name: C.PACKAGE_STATUS[g.status] || g.status,
      contract_count: db.value('SELECT COUNT(*) FROM ipm_contracts WHERE package_id = ? AND deleted_at IS NULL', g.id),
    }, user);
  }
  r.get('/packages', (req, res) => {
    need(svc.canView(req.user), 'Bạn không có quyền xem gói thầu');
    const q = req.query; const where = ['g.deleted_at IS NULL', 'p.deleted_at IS NULL']; const params = [];
    if (toInt(q.project_id)) { where.push('g.project_id = ?'); params.push(toInt(q.project_id)); }
    if (C.PACKAGE_STATUS[q.status]) { where.push('g.status = ?'); params.push(q.status); }
    if (q.field) { where.push('g.field = ?'); params.push(String(q.field)); }
    if (q.q) { where.push('(g.name LIKE ? OR g.plan_decision_no LIKE ? OR p.code LIKE ?)'); params.push(`%${q.q}%`, `%${q.q}%`, `%${q.q}%`); }
    const rows = db.all(`SELECT g.* FROM ipm_packages g JOIN ipm_projects p ON p.id = g.project_id WHERE ${where.join(' AND ')} ORDER BY p.code, g.sort_order, g.id`, ...params);
    res.json(rows.map((g) => decoratePkg(g, req.user)));
  });
  r.post('/packages', ah(async (req, res) => {
    need(svc.canProcure(req.user), 'Bạn không có quyền cập nhật kế hoạch lựa chọn nhà thầu');
    const data = dropMoney(req.user, validate(req.body, pkgSchema), ['price']);
    const p = projectOr404(data.project_id);
    const t = now();
    const id = db.insert('ipm_packages', { status: 'planned', ...data, created_by: req.user.id, created_at: t, updated_at: t });
    audit.log(req, 'ipm.package.create', 'ipm_project', p.id, `Thêm gói thầu “${data.name}” (dự án ${p.code})`);
    res.json({ id });
  }));
  const pkgOr404 = (id) => { const g = db.get('SELECT * FROM ipm_packages WHERE id = ? AND deleted_at IS NULL', id); if (!g) throw notFound('Không tìm thấy gói thầu'); return g; };
  r.get('/packages/:gid', (req, res) => {
    need(svc.canView(req.user), 'Bạn không có quyền xem gói thầu');
    res.json(decoratePkg(pkgOr404(idOf(req.params.gid, 'gói thầu')), req.user));
  });
  r.put('/packages/:gid', ah(async (req, res) => {
    need(svc.canProcure(req.user), 'Bạn không có quyền cập nhật gói thầu');
    const g = pkgOr404(idOf(req.params.gid, 'gói thầu'));
    const data = dropMoney(req.user, validate(req.body, pkgSchema, { partial: true }), ['price']);
    if (data.project_id && data.project_id !== g.project_id) {
      projectOr404(data.project_id);
      if (db.value('SELECT COUNT(*) FROM ipm_contracts WHERE package_id = ? AND deleted_at IS NULL', g.id)) throw badRequest('Gói thầu đã có hợp đồng — không chuyển sang dự án khác được');
    }
    db.update('ipm_packages', g.id, { ...data, updated_at: now() });
    audit.log(req, 'ipm.package.update', 'ipm_project', g.project_id, `Cập nhật gói thầu “${data.name || g.name}”`, { fields: Object.keys(data) });
    res.json({ ok: true });
  }));
  /** Kết quả lựa chọn nhà thầu: nhà thầu trúng, giá trúng thầu, quyết định phê duyệt kết quả. */
  r.put('/packages/:gid/result', ah(async (req, res) => {
    need(svc.canProcure(req.user), 'Bạn không có quyền cập nhật kết quả lựa chọn nhà thầu');
    const g = pkgOr404(idOf(req.params.gid, 'gói thầu'));
    const data = dropMoney(req.user, validate(req.body, {
      contractor_id: { type: 'int', required: true, label: 'Nhà thầu trúng thầu' },
      award_price: { ...MONEY, label: 'Giá trúng thầu' },
      award_decision_no: { type: 'string', required: true, max: 100, label: 'Số quyết định phê duyệt kết quả' },
      award_decision_date: { type: 'date', required: true, label: 'Ngày quyết định' },
    }), ['award_price']);
    if (!db.get('SELECT 1 FROM ipm_contractors WHERE id = ? AND deleted_at IS NULL', data.contractor_id)) throw badRequest('Nhà thầu không tồn tại');
    db.update('ipm_packages', g.id, { ...data, status: 'awarded', updated_at: now() });
    audit.log(req, 'ipm.package.result', 'ipm_project', g.project_id, `Kết quả lựa chọn nhà thầu gói “${g.name}”: QĐ ${data.award_decision_no}`);
    res.json({ ok: true });
  }));
  r.delete('/packages/:gid', ah(async (req, res) => {
    need(svc.canProcure(req.user), 'Bạn không có quyền xóa gói thầu');
    const g = pkgOr404(idOf(req.params.gid, 'gói thầu'));
    if (db.value('SELECT COUNT(*) FROM ipm_contracts WHERE package_id = ? AND deleted_at IS NULL', g.id)) throw badRequest('Gói thầu đã có hợp đồng — không xóa được');
    db.update('ipm_packages', g.id, { deleted_at: now() });
    audit.log(req, 'ipm.package.delete', 'ipm_project', g.project_id, `Xóa gói thầu “${g.name}”`);
    res.json({ ok: true });
  }));

  // ================================================================== NHÀ THẦU (danh mục dùng chung)
  const kSchema = {
    name: { type: 'string', required: true, max: 300, label: 'Tên nhà thầu' },
    tax_code: { type: 'string', max: 20, pattern: /^[0-9][0-9-]{8,19}$/, label: 'Mã số thuế' },
    address: { type: 'string', max: 500, label: 'Địa chỉ' },
    representative: { type: 'string', max: 200, label: 'Người đại diện' },
    rep_title: { type: 'string', max: 200, label: 'Chức vụ người đại diện' },
    phone: { type: 'string', max: 40, label: 'Điện thoại' },
    email: { type: 'string', max: 150, pattern: /^[^\s@]+@[^\s@]+\.[^\s@]+$/, label: 'Thư điện tử' },
    note: { type: 'string', max: 2000, label: 'Ghi chú' },
  };
  const taxTaken = (tax, exceptId = 0) => !!tax && !!db.get('SELECT 1 FROM ipm_contractors WHERE deleted_at IS NULL AND tax_code = ? AND id <> ?', tax, exceptId);
  r.get('/contractors', (req, res) => {
    need(svc.canView(req.user), 'Bạn không có quyền xem danh mục nhà thầu');
    const q = req.query; const where = ['k.deleted_at IS NULL']; const params = [];
    if (q.q) { where.push('(k.name LIKE ? OR k.tax_code LIKE ? OR k.representative LIKE ?)'); params.push(`%${q.q}%`, `%${q.q}%`, `%${q.q}%`); }
    const rows = db.all(`SELECT k.*, (SELECT COUNT(*) FROM ipm_contracts c WHERE c.contractor_id = k.id AND c.deleted_at IS NULL) AS contract_count,
                           (SELECT COUNT(*) FROM ipm_contractor_reviews v WHERE v.contractor_id = k.id AND v.deleted_at IS NULL) AS review_count,
                           (SELECT v.rating FROM ipm_contractor_reviews v WHERE v.contractor_id = k.id AND v.deleted_at IS NULL ORDER BY v.review_date DESC, v.id DESC LIMIT 1) AS last_rating
                         FROM ipm_contractors k WHERE ${where.join(' AND ')} ORDER BY k.name`, ...params);
    res.json(rows.map((k) => ({ ...k, last_rating_name: C.RATINGS[k.last_rating] || null })));
  });
  r.post('/contractors', ah(async (req, res) => {
    need(svc.canProcure(req.user), 'Bạn không có quyền cập nhật danh mục nhà thầu');
    const data = validate(req.body, kSchema);
    if (taxTaken(data.tax_code)) throw conflict(`Mã số thuế ${data.tax_code} đã có trong danh mục`);
    const t = now();
    const id = db.insert('ipm_contractors', { ...data, tax_code: data.tax_code || null, created_by: req.user.id, created_at: t, updated_at: t });
    audit.log(req, 'ipm.contractor.create', 'ipm_contractor', id, `Thêm nhà thầu ${data.name}`);
    res.json({ id });
  }));
  const kOr404 = (id) => { const k = db.get('SELECT * FROM ipm_contractors WHERE id = ? AND deleted_at IS NULL', id); if (!k) throw notFound('Không tìm thấy nhà thầu'); return k; };
  r.get('/contractors/:kid', (req, res) => {
    need(svc.canView(req.user), 'Bạn không có quyền xem nhà thầu');
    const k = kOr404(idOf(req.params.kid, 'nhà thầu'));
    const contracts = db.all('SELECT * FROM ipm_contracts WHERE contractor_id = ? AND deleted_at IS NULL ORDER BY sign_date DESC', k.id);
    const fig = svc.contractFigures(contracts.map((c) => c.id));
    const reviews = db.all(`SELECT v.*, u.full_name AS reviewer_name, c.number AS contract_number, p.code AS project_code
                            FROM ipm_contractor_reviews v LEFT JOIN users u ON u.id = v.reviewer_id LEFT JOIN ipm_contracts c ON c.id = v.contract_id
                            LEFT JOIN ipm_projects p ON p.id = v.project_id
                            WHERE v.contractor_id = ? AND v.deleted_at IS NULL ORDER BY v.review_date DESC, v.id DESC`, k.id)
      .map((v) => ({ ...v, rating_name: C.RATINGS[v.rating] || v.rating }));
    const packages = db.all(`SELECT g.id, g.name, g.award_decision_no, g.award_decision_date, g.award_price, p.code AS project_code FROM ipm_packages g
                             JOIN ipm_projects p ON p.id = g.project_id WHERE g.contractor_id = ? AND g.deleted_at IS NULL ORDER BY g.award_decision_date DESC`, k.id)
      .map((g) => svc.stripValues(g, req.user));
    res.json({ ...k, contracts: contracts.map((c) => svc.decorateContract(c, req.user, fig.get(c.id))), reviews, packages, perms: svc.permsOf(req.user) });
  });
  r.put('/contractors/:kid', ah(async (req, res) => {
    need(svc.canProcure(req.user), 'Bạn không có quyền cập nhật nhà thầu');
    const k = kOr404(idOf(req.params.kid, 'nhà thầu'));
    const data = validate(req.body, kSchema, { partial: true });
    if (data.tax_code && taxTaken(data.tax_code, k.id)) throw conflict(`Mã số thuế ${data.tax_code} đã có trong danh mục`);
    if (data.tax_code === '') data.tax_code = null;
    db.update('ipm_contractors', k.id, { ...data, updated_at: now() });
    audit.log(req, 'ipm.contractor.update', 'ipm_contractor', k.id, `Cập nhật nhà thầu ${data.name || k.name}`, { fields: Object.keys(data) });
    res.json({ ok: true });
  }));
  r.delete('/contractors/:kid', ah(async (req, res) => {
    need(svc.canProcure(req.user), 'Bạn không có quyền xóa nhà thầu');
    const k = kOr404(idOf(req.params.kid, 'nhà thầu'));
    const used = db.value('SELECT COUNT(*) FROM ipm_contracts WHERE contractor_id = ? AND deleted_at IS NULL', k.id)
      + db.value('SELECT COUNT(*) FROM ipm_packages WHERE contractor_id = ? AND deleted_at IS NULL', k.id);
    if (used) throw badRequest('Nhà thầu đã có hợp đồng hoặc kết quả trúng thầu — không xóa được');
    db.update('ipm_contractors', k.id, { deleted_at: now() });
    audit.log(req, 'ipm.contractor.delete', 'ipm_contractor', k.id, `Xóa nhà thầu ${k.name}`);
    res.json({ ok: true });
  }));
  r.post('/contractors/:kid/reviews', ah(async (req, res) => {
    need(svc.canProcure(req.user), 'Bạn không có quyền đánh giá nhà thầu');
    const k = kOr404(idOf(req.params.kid, 'nhà thầu'));
    const data = validate(req.body, {
      contract_id: { type: 'int', label: 'Hợp đồng' },
      review_date: { type: 'date', required: true, label: 'Ngày đánh giá' },
      rating: { type: 'enum', values: Object.keys(C.RATINGS), required: true, label: 'Kết quả đánh giá' },
      score: { type: 'number', min: 0, max: 100, label: 'Điểm' },
      content: { type: 'string', max: 4000, label: 'Nội dung đánh giá' },
    });
    let projectId = null;
    if (data.contract_id) {
      const c = svc.getContract(data.contract_id);
      if (!c || c.contractor_id !== k.id) throw badRequest('Hợp đồng không thuộc nhà thầu này');
      projectId = c.project_id;
    }
    const id = db.insert('ipm_contractor_reviews', { ...data, contractor_id: k.id, project_id: projectId, reviewer_id: req.user.id, created_by: req.user.id, created_at: now() });
    audit.log(req, 'ipm.contractor.review', 'ipm_contractor', k.id, `Đánh giá thực hiện nhà thầu ${k.name}: ${C.RATINGS[data.rating]}`);
    res.json({ id });
  }));
  r.delete('/reviews/:vid', ah(async (req, res) => {
    need(svc.canProcure(req.user), 'Bạn không có quyền xóa đánh giá');
    const v = db.get('SELECT * FROM ipm_contractor_reviews WHERE id = ? AND deleted_at IS NULL', idOf(req.params.vid, 'đánh giá'));
    if (!v) throw notFound('Không tìm thấy đánh giá');
    db.update('ipm_contractor_reviews', v.id, { deleted_at: now() });
    audit.log(req, 'ipm.contractor.review_delete', 'ipm_contractor', v.contractor_id, 'Xóa một đánh giá thực hiện nhà thầu');
    res.json({ ok: true });
  }));

  // ================================================================== HỢP ĐỒNG
  const cSchema = {
    project_id: { type: 'int', required: true, label: 'Dự án' },
    package_id: { type: 'int', label: 'Gói thầu' },
    contractor_id: { type: 'int', required: true, label: 'Nhà thầu' },
    number: { type: 'string', required: true, max: 100, label: 'Số hợp đồng' },
    sign_date: { type: 'date', required: true, label: 'Ngày ký' },
    name: { type: 'string', max: 500, label: 'Tên, nội dung hợp đồng' },
    value: { ...MONEY, label: 'Giá trị hợp đồng' },
    contract_type: { type: 'string', max: 30, label: 'Loại hợp đồng' },
    start_date: { type: 'date', label: 'Ngày bắt đầu thực hiện' },
    end_date: { type: 'date', label: 'Ngày kết thúc thực hiện' },
    status: { type: 'enum', values: Object.keys(C.CONTRACT_STATUS), label: 'Trạng thái' },
    acceptance_date: { type: 'date', label: 'Ngày nghiệm thu hoàn thành' },
    acceptance_no: { type: 'string', max: 100, label: 'Số biên bản nghiệm thu' },
    acceptance_note: { type: 'string', max: 2000, label: 'Ghi chú nghiệm thu' },
    warranty_months: { type: 'int', min: 0, max: 240, label: 'Thời gian bảo hành (tháng)' },
    warranty_end: { type: 'date', label: 'Ngày hết hạn bảo hành' },
    warranty_note: { type: 'string', max: 2000, label: 'Ghi chú bảo hành' },
    settlement_value: { ...MONEY, label: 'Giá trị quyết toán' },
    note: { type: 'string', max: 3000, label: 'Ghi chú' },
  };
  /** Số hợp đồng đã có trong dự án (so sánh không phân biệt hoa thường, kể cả chữ có dấu như “HĐ”). */
  const numberTaken = (pid, number, exceptId = 0) => db.all('SELECT number FROM ipm_contracts WHERE deleted_at IS NULL AND project_id = ? AND id <> ?', pid, exceptId)
    .some((x) => String(x.number || '').trim().toLowerCase() === String(number || '').trim().toLowerCase());
  function checkContractRefs(data, cur = {}) {
    const pid = data.project_id || cur.project_id;
    if (data.project_id) projectOr404(data.project_id);
    const pkgId = data.package_id !== undefined ? data.package_id : cur.package_id;
    if (pkgId) {
      const g = db.get('SELECT project_id FROM ipm_packages WHERE id = ? AND deleted_at IS NULL', pkgId);
      if (!g) throw badRequest('Gói thầu không tồn tại');
      if (g.project_id !== pid) throw badRequest('Gói thầu không thuộc dự án đã chọn');
    }
    if (data.contractor_id && !db.get('SELECT 1 FROM ipm_contractors WHERE id = ? AND deleted_at IS NULL', data.contractor_id)) throw badRequest('Nhà thầu không tồn tại');
    const s = data.start_date !== undefined ? data.start_date : cur.start_date;
    const e = data.end_date !== undefined ? data.end_date : cur.end_date;
    if (s && e && e < s) throw badRequest('Ngày kết thúc phải sau ngày bắt đầu');
    // Tự tính ngày hết hạn bảo hành từ ngày nghiệm thu + số tháng (nếu chưa nhập)
    const acc = data.acceptance_date !== undefined ? data.acceptance_date : cur.acceptance_date;
    const wm = data.warranty_months !== undefined ? data.warranty_months : cur.warranty_months;
    if (acc && wm && data.warranty_end === undefined && (data.acceptance_date !== undefined || data.warranty_months !== undefined)) {
      const d = new Date(`${acc}T00:00:00`); d.setMonth(d.getMonth() + wm);
      data.warranty_end = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    }
  }
  r.get('/contracts', (req, res) => {
    need(svc.canView(req.user), 'Bạn không có quyền xem hợp đồng');
    const q = req.query; const where = ['c.deleted_at IS NULL', 'p.deleted_at IS NULL']; const params = [];
    if (toInt(q.project_id)) { where.push('c.project_id = ?'); params.push(toInt(q.project_id)); }
    if (toInt(q.contractor_id)) { where.push('c.contractor_id = ?'); params.push(toInt(q.contractor_id)); }
    if (toInt(q.package_id)) { where.push('c.package_id = ?'); params.push(toInt(q.package_id)); }
    if (C.CONTRACT_STATUS[q.status]) { where.push('c.status = ?'); params.push(q.status); }
    if (q.warranty === '1') { where.push('c.acceptance_date IS NOT NULL AND c.warranty_end >= ?'); params.push(today()); }
    if (q.q) { where.push('(c.number LIKE ? OR c.name LIKE ? OR k.name LIKE ? OR p.code LIKE ?)'); params.push(`%${q.q}%`, `%${q.q}%`, `%${q.q}%`, `%${q.q}%`); }
    const rows = db.all(`SELECT c.* FROM ipm_contracts c JOIN ipm_projects p ON p.id = c.project_id LEFT JOIN ipm_contractors k ON k.id = c.contractor_id
                         WHERE ${where.join(' AND ')} ORDER BY c.sign_date DESC, c.id DESC`, ...params);
    const fig = svc.contractFigures(rows.map((c) => c.id));
    res.json(rows.map((c) => svc.decorateContract(c, req.user, fig.get(c.id))));
  });
  r.post('/contracts', ah(async (req, res) => {
    need(svc.canProcure(req.user), 'Bạn không có quyền thêm hợp đồng');
    const data = dropMoney(req.user, validate(req.body, cSchema), ['value', 'settlement_value']);
    checkContractRefs(data);
    if (numberTaken(data.project_id, data.number)) throw conflict(`Số hợp đồng ${data.number} đã có trong dự án`);
    const t = now();
    const id = db.insert('ipm_contracts', { status: 'active', ...data, created_by: req.user.id, created_at: t, updated_at: t });
    if (data.package_id) db.run("UPDATE ipm_packages SET status = 'awarded', contractor_id = COALESCE(contractor_id, ?), updated_at = ? WHERE id = ?", data.contractor_id, t, data.package_id);
    audit.log(req, 'ipm.contract.create', 'ipm_contract', id, `Thêm hợp đồng số ${data.number}`);
    res.json({ id });
  }));
  const cOr404 = (id) => { const c = svc.getContract(id); if (!c) throw notFound('Không tìm thấy hợp đồng'); return c; };
  r.get('/contracts/:cid', (req, res) => {
    need(svc.canView(req.user), 'Bạn không có quyền xem hợp đồng');
    const c = cOr404(idOf(req.params.cid, 'hợp đồng'));
    const fig = svc.contractFigures([c.id]).get(c.id);
    const out = svc.decorateContract(c, req.user, fig);
    out.amendments = db.all('SELECT * FROM ipm_contract_amendments WHERE contract_id = ? AND deleted_at IS NULL ORDER BY COALESCE(sign_date, \'9999\'), id', c.id)
      .map((a) => svc.stripValues(a, req.user));
    if (svc.canFinance(req.user)) {
      const t = today();
      out.guarantees = db.all('SELECT * FROM ipm_guarantees WHERE contract_id = ? AND deleted_at IS NULL ORDER BY expiry_date', c.id)
        .map((g) => ({ ...g, kind_name: C.GUARANTEE_KINDS[g.kind] || g.kind, status_name: C.GUARANTEE_STATUS[g.status] || g.status, days_left: g.expiry_date ? Math.round((Date.parse(g.expiry_date) - Date.parse(t)) / 86400000) : null }));
      out.disbursements = db.all('SELECT * FROM ipm_disbursements WHERE contract_id = ? AND deleted_at IS NULL ORDER BY pay_date, id', c.id)
        .map((d) => ({ ...d, kind_name: C.DISB_KINDS[d.kind] || d.kind, source_name: svc.cat.nameOf('funding_sources', d.funding_source) }));
    }
    out.reviews = db.all(`SELECT v.*, u.full_name AS reviewer_name FROM ipm_contractor_reviews v LEFT JOIN users u ON u.id = v.reviewer_id
                          WHERE v.contract_id = ? AND v.deleted_at IS NULL ORDER BY v.review_date DESC`, c.id).map((v) => ({ ...v, rating_name: C.RATINGS[v.rating] || v.rating }));
    out.perms = svc.permsOf(req.user);
    res.json(out);
  });
  r.put('/contracts/:cid', ah(async (req, res) => {
    need(svc.canProcure(req.user), 'Bạn không có quyền sửa hợp đồng');
    const c = cOr404(idOf(req.params.cid, 'hợp đồng'));
    const data = dropMoney(req.user, validate(req.body, cSchema, { partial: true }), ['value', 'settlement_value']);
    if (data.project_id && data.project_id !== c.project_id && db.value('SELECT COUNT(*) FROM ipm_disbursements WHERE contract_id = ? AND deleted_at IS NULL', c.id)) {
      throw badRequest('Hợp đồng đã có giải ngân — không chuyển sang dự án khác được');
    }
    checkContractRefs(data, c);
    if (data.number && numberTaken(data.project_id || c.project_id, data.number, c.id)) {
      throw conflict(`Số hợp đồng ${data.number} đã có trong dự án`);
    }
    db.update('ipm_contracts', c.id, { ...data, updated_at: now() });
    audit.log(req, 'ipm.contract.update', 'ipm_contract', c.id, `Cập nhật hợp đồng số ${data.number || c.number}`, { fields: Object.keys(data) });
    res.json({ ok: true });
  }));
  r.delete('/contracts/:cid', ah(async (req, res) => {
    need(svc.canProcure(req.user), 'Bạn không có quyền xóa hợp đồng');
    const c = cOr404(idOf(req.params.cid, 'hợp đồng'));
    if (db.value('SELECT COUNT(*) FROM ipm_disbursements WHERE contract_id = ? AND deleted_at IS NULL', c.id)) throw badRequest('Hợp đồng đã có tạm ứng, thanh toán — không xóa được');
    db.update('ipm_contracts', c.id, { deleted_at: now() });
    audit.log(req, 'ipm.contract.delete', 'ipm_contract', c.id, `Xóa hợp đồng số ${c.number}`);
    res.json({ ok: true });
  }));

  // ---- Phụ lục điều chỉnh
  const amSchema = {
    number: { type: 'string', required: true, max: 100, label: 'Số phụ lục' },
    sign_date: { type: 'date', label: 'Ngày ký' },
    content: { type: 'string', max: 3000, label: 'Nội dung điều chỉnh' },
    value_change: { type: 'int', min: -1e15, max: 1e15, label: 'Giá trị tăng (+) / giảm (-)' },
    new_end_date: { type: 'date', label: 'Thời hạn thực hiện mới' },
  };
  r.post('/contracts/:cid/amendments', ah(async (req, res) => {
    need(svc.canProcure(req.user), 'Bạn không có quyền cập nhật phụ lục hợp đồng');
    const c = cOr404(idOf(req.params.cid, 'hợp đồng'));
    const data = dropMoney(req.user, validate(req.body, amSchema), ['value_change']);
    const id = db.insert('ipm_contract_amendments', { value_change: 0, ...data, contract_id: c.id, created_by: req.user.id, created_at: now(), updated_at: now() });
    audit.log(req, 'ipm.amendment.create', 'ipm_contract', c.id, `Thêm phụ lục ${data.number} hợp đồng số ${c.number}`);
    res.json({ id });
  }));
  const amOr404 = (id) => { const a = db.get('SELECT * FROM ipm_contract_amendments WHERE id = ? AND deleted_at IS NULL', id); if (!a) throw notFound('Không tìm thấy phụ lục'); return a; };
  r.put('/amendments/:aid', ah(async (req, res) => {
    need(svc.canProcure(req.user), 'Bạn không có quyền sửa phụ lục');
    const a = amOr404(idOf(req.params.aid, 'phụ lục'));
    const data = dropMoney(req.user, validate(req.body, amSchema, { partial: true }), ['value_change']);
    db.update('ipm_contract_amendments', a.id, { ...data, updated_at: now() });
    audit.log(req, 'ipm.amendment.update', 'ipm_contract', a.contract_id, `Sửa phụ lục ${data.number || a.number}`);
    res.json({ ok: true });
  }));
  r.delete('/amendments/:aid', ah(async (req, res) => {
    need(svc.canProcure(req.user), 'Bạn không có quyền xóa phụ lục');
    const a = amOr404(idOf(req.params.aid, 'phụ lục'));
    db.update('ipm_contract_amendments', a.id, { deleted_at: now() });
    audit.log(req, 'ipm.amendment.delete', 'ipm_contract', a.contract_id, `Xóa phụ lục ${a.number}`);
    res.json({ ok: true });
  }));

  // ---- Bảo lãnh (thực hiện hợp đồng, tạm ứng, bảo hành) — số liệu tài chính: chỉ ipm.finance
  const gSchema = {
    kind: { type: 'enum', values: Object.keys(C.GUARANTEE_KINDS), required: true, label: 'Loại bảo lãnh' },
    bank: { type: 'string', required: true, max: 200, label: 'Ngân hàng, tổ chức bảo lãnh' },
    number: { type: 'string', max: 100, label: 'Số thư bảo lãnh' },
    value: { ...MONEY, label: 'Giá trị bảo lãnh' },
    issue_date: { type: 'date', label: 'Ngày phát hành' },
    expiry_date: { type: 'date', required: true, label: 'Hiệu lực đến ngày' },
    status: { type: 'enum', values: Object.keys(C.GUARANTEE_STATUS), label: 'Trạng thái' },
    note: { type: 'string', max: 2000, label: 'Ghi chú' },
  };
  r.post('/contracts/:cid/guarantees', ah(async (req, res) => {
    need(svc.canFinance(req.user), 'Chỉ Phòng Kế hoạch – Tài chính (quyền ipm.finance) được cập nhật bảo lãnh');
    const c = cOr404(idOf(req.params.cid, 'hợp đồng'));
    const data = validate(req.body, gSchema);
    if (data.issue_date && data.expiry_date < data.issue_date) throw badRequest('Ngày hết hiệu lực phải sau ngày phát hành');
    const id = db.insert('ipm_guarantees', { status: 'active', ...data, contract_id: c.id, created_by: req.user.id, created_at: now(), updated_at: now() });
    audit.log(req, 'ipm.guarantee.create', 'ipm_contract', c.id, `Thêm ${C.GUARANTEE_KINDS[data.kind].toLowerCase()} hợp đồng số ${c.number}, hiệu lực đến ${data.expiry_date}`);
    res.json({ id });
  }));
  const gOr404 = (id) => { const g = db.get('SELECT * FROM ipm_guarantees WHERE id = ? AND deleted_at IS NULL', id); if (!g) throw notFound('Không tìm thấy bảo lãnh'); return g; };
  r.put('/guarantees/:bid', ah(async (req, res) => {
    need(svc.canFinance(req.user), 'Chỉ Phòng Kế hoạch – Tài chính được cập nhật bảo lãnh');
    const g = gOr404(idOf(req.params.bid, 'bảo lãnh'));
    const data = validate(req.body, gSchema, { partial: true });
    const issue = data.issue_date !== undefined ? data.issue_date : g.issue_date;
    const exp = data.expiry_date !== undefined ? data.expiry_date : g.expiry_date;
    if (issue && exp && exp < issue) throw badRequest('Ngày hết hiệu lực phải sau ngày phát hành');
    const patch = { ...data, updated_at: now() };
    if (data.expiry_date && data.expiry_date !== g.expiry_date) patch.reminded_stage = null; // gia hạn → nhắc lại từ đầu
    db.update('ipm_guarantees', g.id, patch);
    audit.log(req, 'ipm.guarantee.update', 'ipm_contract', g.contract_id, `Cập nhật bảo lãnh${data.expiry_date ? `, hiệu lực đến ${data.expiry_date}` : ''}${data.status ? `, ${C.GUARANTEE_STATUS[data.status]}` : ''}`);
    res.json({ ok: true });
  }));
  r.delete('/guarantees/:bid', ah(async (req, res) => {
    need(svc.canFinance(req.user), 'Chỉ Phòng Kế hoạch – Tài chính được xóa bảo lãnh');
    const g = gOr404(idOf(req.params.bid, 'bảo lãnh'));
    db.update('ipm_guarantees', g.id, { deleted_at: now() });
    audit.log(req, 'ipm.guarantee.delete', 'ipm_contract', g.contract_id, 'Xóa một bảo lãnh');
    res.json({ ok: true });
  }));
  /** Bảo lãnh còn hiệu lực sắp hết hạn trong N ngày (mặc định theo mốc nhắc lớn nhất). */
  r.get('/guarantees', (req, res) => {
    need(svc.canFinance(req.user), 'Chỉ người có quyền tài chính dự án được xem bảo lãnh');
    const o = svc.cat.options();
    const days = Math.min(3650, toInt(req.query.days) || Math.max(...o.guarantee_remind_days, 30));
    const t = today();
    const lim = new Date(`${t}T00:00:00`); lim.setDate(lim.getDate() + days);
    const limStr = `${lim.getFullYear()}-${String(lim.getMonth() + 1).padStart(2, '0')}-${String(lim.getDate()).padStart(2, '0')}`;
    const all = req.query.all === '1';
    const rows = db.all(`SELECT g.*, c.number AS contract_number, c.project_id, p.code AS project_code, p.name AS project_name, k.name AS contractor_name
                         FROM ipm_guarantees g JOIN ipm_contracts c ON c.id = g.contract_id AND c.deleted_at IS NULL
                         JOIN ipm_projects p ON p.id = c.project_id AND p.deleted_at IS NULL LEFT JOIN ipm_contractors k ON k.id = c.contractor_id
                         WHERE g.deleted_at IS NULL AND g.status = 'active' ${all ? '' : 'AND g.expiry_date <= ?'} ORDER BY g.expiry_date`, ...(all ? [] : [limStr]));
    res.json(rows.map((g) => ({ ...g, kind_name: C.GUARANTEE_KINDS[g.kind] || g.kind, days_left: Math.round((Date.parse(g.expiry_date) - Date.parse(t)) / 86400000) })));
  });
}

module.exports = { procureRoutes };
