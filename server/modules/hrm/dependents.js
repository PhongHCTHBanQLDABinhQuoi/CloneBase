'use strict';
/**
 * NGƯỜI PHỤ THUỘC, GIA ĐÌNH (bảng hrm_dependents — module Tiền lương đọc để tính giảm trừ gia cảnh).
 *  - Chính chủ và người có ĐÚNG quyền hrm.manage xem được (số định danh, mã số thuế là dữ liệu nhạy cảm).
 *  - HR thêm/sửa/xóa trực tiếp; nhân viên tự khai → tạo đề xuất cập nhật (mục Đề xuất), HR duyệt.
 *  - Xuất danh sách đăng ký người phụ thuộc theo các cột mẫu 07/ĐK-NPT-TNCN (Thông tư 80/2021/TT-BTC) — HCTH xác nhận phiên bản mẫu đang áp dụng.
 */
const { ah, validate, badRequest, forbidden, notFound, toInt, sendCsv, now, today } = require('../../core/http');
const { inList } = require('./service');

const RELATIONS = ['Con', 'Vợ', 'Chồng', 'Cha đẻ', 'Mẹ đẻ', 'Cha vợ', 'Mẹ vợ', 'Cha chồng', 'Mẹ chồng', 'Cha nuôi', 'Mẹ nuôi', 'Anh ruột', 'Chị ruột', 'Em ruột', 'Ông nội', 'Bà nội', 'Ông ngoại', 'Bà ngoại', 'Cháu ruột', 'Người khác'];
const SCHEMA = {
  full_name: { type: 'string', required: true, max: 200, label: 'Họ và tên' },
  relation: { type: 'string', required: true, max: 60, label: 'Quan hệ' },
  dob: { type: 'date', label: 'Ngày sinh' },
  id_number: { type: 'string', max: 20, label: 'Số định danh/CCCD' },
  tax_code: { type: 'string', max: 20, label: 'Mã số thuế' },
  is_tax_dependent: { type: 'bool', label: 'Đăng ký giảm trừ gia cảnh' },
  from_date: { type: 'date', label: 'Giảm trừ từ ngày' },
  to_date: { type: 'date', label: 'Giảm trừ đến ngày' },
  note: { type: 'string', max: 1000, label: 'Ghi chú' },
};

function check(d) {
  if (d.to_date && d.from_date && d.to_date < d.from_date) throw badRequest('“Đến ngày” giảm trừ phải sau “Từ ngày”');
  if (d.is_tax_dependent && !d.from_date) throw badRequest('Người phụ thuộc đăng ký giảm trừ gia cảnh cần có “Giảm trừ từ ngày”');
  if (d.dob && d.dob > today()) throw badRequest('Ngày sinh không được sau ngày hiện tại');
  for (const k of ['id_number', 'tax_code']) if (typeof d[k] === 'string') d[k] = d[k].replace(/\s+/g, '') || null;
}

function extend(ctx, svc) {
  const { db } = ctx;
  const T = () => now();
  /** Thêm / sửa / xóa người phụ thuộc (đã qua kiểm quyền). Trả về id. */
  function applyDependent(actor, uid, action, targetId, payload) {
    if (action === 'create') {
      const d = validate(payload, SCHEMA); check(d);
      return db.insert('hrm_dependents', { ...d, is_tax_dependent: d.is_tax_dependent ? 1 : 0, user_id: uid, created_at: T(), updated_at: T() });
    }
    const row = db.get('SELECT * FROM hrm_dependents WHERE id = ? AND user_id = ? AND deleted_at IS NULL', targetId, uid);
    if (!row) throw notFound('Không tìm thấy người phụ thuộc (có thể đã bị xóa)');
    if (action === 'delete') { db.update('hrm_dependents', row.id, { deleted_at: T(), updated_at: T() }); return row.id; }
    const d = validate(payload, SCHEMA, { partial: true });
    const merged = { ...row, ...d }; check(merged);
    for (const k of ['id_number', 'tax_code']) if (k in d) d[k] = merged[k];
    db.update('hrm_dependents', row.id, { ...d, updated_at: T() });
    return row.id;
  }
  svc.applyDependent = applyDependent;
  svc.DEPENDENT_RELATIONS = RELATIONS;
  /** Người phụ thuộc đang được giảm trừ tại một ngày (module Tiền lương có thể gọi). */
  svc.taxDependentsAt = (uid, date = today()) => db.all(`SELECT id, full_name, relation, from_date, to_date FROM hrm_dependents
      WHERE user_id = ? AND deleted_at IS NULL AND is_tax_dependent = 1 AND (from_date IS NULL OR from_date <= ?) AND (to_date IS NULL OR to_date >= ?)`, uid, date, date);
}

function routes(r, ctx, H) {
  const { db, audit, notify } = ctx;
  const { svc, needSensitive, T } = H;

  const loadOwner = (req, uid) => {
    const u = svc.userRow(uid);
    if (!u) throw notFound('Không tìm thấy nhân sự');
    if (!svc.canViewSensitive(req.user, uid)) throw forbidden('Chỉ chính chủ và cán bộ tổ chức – nhân sự xem được thông tin gia đình');
    return u;
  };
  const isHr = (req) => svc.hasSensitive(req.user);

  r.get('/dependents/meta', (req, res) => res.json({ relations: RELATIONS }));

  r.get('/people/:uid/dependents', (req, res) => {
    const uid = toInt(req.params.uid);
    loadOwner(req, uid);
    const td = today();
    const rows = db.all('SELECT * FROM hrm_dependents WHERE user_id = ? AND deleted_at IS NULL ORDER BY is_tax_dependent DESC, dob, id', uid)
      .map((d) => ({ ...d, active: !!d.is_tax_dependent && (!d.from_date || d.from_date <= td) && (!d.to_date || d.to_date >= td) }));
    const pending = db.all(`SELECT id, action, target_id, summary, created_at FROM hrm_change_requests WHERE user_id = ? AND kind = 'dependent' AND status = 'pending' AND deleted_at IS NULL ORDER BY id`, uid);
    res.json({ rows, pending, can: { manage: isHr(req), request: uid === req.user.id && !isHr(req) } });
  });

  r.post('/people/:uid/dependents', ah(async (req, res) => {
    const uid = toInt(req.params.uid);
    const u = loadOwner(req, uid);
    const d = validate(req.body, SCHEMA); check(d);
    if (isHr(req)) {
      const id = svc.applyDependent(req.user, uid, 'create', null, d);
      audit.log(req, 'hrm.dependent.create', 'user', uid, `Thêm 1 người phụ thuộc cho ${u.full_name}`);
      if (uid !== req.user.id) notify.send([uid], { type: 'hrm.update', title: 'Phòng HCTH cập nhật thông tin người phụ thuộc của bạn', body: `${d.full_name} (${d.relation})`, link: `/hrm/${uid}?tab=family`, actorId: req.user.id });
      return res.json({ id, request_id: null });
    }
    if (uid !== req.user.id) throw forbidden('Bạn chỉ được khai báo người phụ thuộc của chính mình');
    const cr = svc.createChangeRequest(req, uid, { kind: 'dependent', action: 'create', payload: d, note: req.body.request_note || null });
    res.json({ id: null, request_id: cr.id });
  }));

  const loadDep = (req) => {
    const row = db.get('SELECT * FROM hrm_dependents WHERE id = ? AND deleted_at IS NULL', toInt(req.params.rid));
    if (!row) throw notFound('Không tìm thấy người phụ thuộc');
    loadOwner(req, row.user_id);
    return row;
  };
  r.put('/dependents/:rid', ah(async (req, res) => {
    const row = loadDep(req);
    const d = validate(req.body, SCHEMA, { partial: true });
    check({ ...row, ...d });
    if (isHr(req)) {
      svc.applyDependent(req.user, row.user_id, 'update', row.id, d);
      audit.log(req, 'hrm.dependent.update', 'user', row.user_id, `Sửa 1 người phụ thuộc của ${(svc.userRow(row.user_id) || {}).full_name || ''}`);
      return res.json({ ok: true, request_id: null });
    }
    if (row.user_id !== req.user.id) throw forbidden('Bạn chỉ được đề nghị sửa người phụ thuộc của chính mình');
    const cr = svc.createChangeRequest(req, row.user_id, { kind: 'dependent', action: 'update', target_id: row.id, payload: d, note: req.body.request_note || null });
    res.json({ ok: true, request_id: cr.id });
  }));
  r.delete('/dependents/:rid', ah(async (req, res) => {
    const row = loadDep(req);
    if (isHr(req)) {
      svc.applyDependent(req.user, row.user_id, 'delete', row.id, {});
      audit.log(req, 'hrm.dependent.delete', 'user', row.user_id, `Xóa 1 người phụ thuộc của ${(svc.userRow(row.user_id) || {}).full_name || ''}`);
      return res.json({ ok: true, request_id: null });
    }
    if (row.user_id !== req.user.id) throw forbidden('Bạn chỉ được đề nghị xóa người phụ thuộc của chính mình');
    const cr = svc.createChangeRequest(req, row.user_id, { kind: 'dependent', action: 'delete', target_id: row.id, payload: {}, note: (req.body && req.body.request_note) || null });
    res.json({ ok: true, request_id: cr.id });
  }));

  /**
   * Danh sách đăng ký người phụ thuộc theo cột mẫu 07/ĐK-NPT-TNCN (bảng tổng hợp đăng ký người phụ thuộc cho người nộp thuế).
   * Chỉ người có ĐÚNG quyền hrm.manage (có số định danh, mã số thuế). Tham số: from (đăng ký từ ngày), department_id, all=1 (cả người không giảm trừ).
   */
  r.get('/dependents/export', (req, res) => {
    needSensitive(req);
    const where = ['d.deleted_at IS NULL', 'u.deleted_at IS NULL']; const params = [];
    if (req.query.all !== '1') where.push('d.is_tax_dependent = 1');
    if (req.query.active !== '0') { where.push('(d.to_date IS NULL OR d.to_date >= ?)'); params.push(today()); }
    if (req.query.from) { where.push('COALESCE(d.from_date, substr(d.created_at, 1, 10)) >= ?'); params.push(String(req.query.from).slice(0, 10)); }
    if (toInt(req.query.department_id)) { const ids = [...ctx.rbac.withDescendants([toInt(req.query.department_id)])]; where.push(`u.department_id IN (${inList(ids)})`); params.push(...ids); }
    const rows = db.all(`SELECT d.*, u.full_name AS taxpayer_name, u.employee_code, u.username, p.tax_code AS taxpayer_tax_code
                         FROM hrm_dependents d JOIN users u ON u.id = d.user_id LEFT JOIN hrm_profiles p ON p.user_id = d.user_id
                         LEFT JOIN departments dp ON dp.id = u.department_id
                         WHERE ${where.join(' AND ')} ORDER BY dp.sort_order, u.sort_order, u.full_name, d.dob, d.id`, ...params);
    const nat = ctx.settings.get('hrm.dependent_nationality', 'Việt Nam');
    const mmYYYY = (s) => (s ? `${String(s).slice(5, 7)}/${String(s).slice(0, 4)}` : '');
    rows.forEach((x, i) => { x._stt = i + 1; });
    const cols = [
      { label: 'STT', key: '_stt' },
      { label: 'Họ và tên người nộp thuế', key: 'taxpayer_name' },
      { label: 'Mã số thuế của người nộp thuế', key: 'taxpayer_tax_code', type: 'text' },
      { label: 'Họ và tên người phụ thuộc', key: 'full_name' },
      { label: 'Ngày sinh người phụ thuộc', value: (x) => svc.fmtD(x.dob) },
      { label: 'Mã số thuế của người phụ thuộc', key: 'tax_code', type: 'text' },
      { label: 'Quốc tịch người phụ thuộc', value: () => nat },
      { label: 'Số CCCD/định danh cá nhân/hộ chiếu của người phụ thuộc', key: 'id_number', type: 'text' },
      { label: 'Quan hệ với người nộp thuế', key: 'relation' },
      { label: 'Giấy khai sinh: Số', value: () => '' },
      { label: 'Giấy khai sinh: Quyển số', value: () => '' },
      { label: 'Giấy khai sinh: Quốc gia', value: () => '' },
      { label: 'Giấy khai sinh: Tỉnh/Thành phố', value: () => '' },
      { label: 'Giấy khai sinh: Quận/Huyện', value: () => '' },
      { label: 'Giấy khai sinh: Phường/Xã', value: () => '' },
      { label: 'Thời gian tính giảm trừ: Từ tháng', value: (x) => mmYYYY(x.from_date), type: 'text' },
      { label: 'Thời gian tính giảm trừ: Đến tháng', value: (x) => mmYYYY(x.to_date), type: 'text' },
    ];
    audit.log(req, 'hrm.dependent.export', 'user', null, `Xuất danh sách đăng ký người phụ thuộc (mẫu 07/ĐK-NPT-TNCN), ${rows.length} dòng`);
    sendCsv(res, `07-DK-NPT-TNCN-${today()}.csv`, cols, rows);
  });

  void T;
}

module.exports = { extend, routes, RELATIONS };
