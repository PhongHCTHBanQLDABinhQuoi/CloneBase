'use strict';
/**
 * DANH MỤC: loại hợp đồng (số ngày nhắc hết hạn riêng theo loại), lý do nghỉ việc.
 * Đọc: mọi người dùng đã đăng nhập (dùng cho biểu mẫu); sửa: quyền quản lý hồ sơ.
 */
const { ah, validate, badRequest, notFound, toInt } = require('../../core/http');

const CT_SCHEMA = {
  code: { type: 'string', max: 30, label: 'Mã loại' },
  name: { type: 'string', required: true, max: 200, label: 'Tên loại hợp đồng' },
  has_term: { type: 'bool', label: 'Có thời hạn' },
  remind_days: { type: 'int', min: 0, max: 365, label: 'Số ngày nhắc trước khi hết hạn' },
  note: { type: 'string', max: 1000 }, sort_order: { type: 'int', min: 0, max: 9999 }, active: { type: 'bool' },
};
const LR_SCHEMA = {
  code: { type: 'string', max: 30, label: 'Mã' },
  name: { type: 'string', required: true, max: 300, label: 'Lý do nghỉ việc' },
  category: { type: 'enum', values: ['voluntary', 'involuntary', 'retire', 'transfer', 'other'], required: true, label: 'Nhóm lý do' },
  sort_order: { type: 'int', min: 0, max: 9999 }, active: { type: 'bool' },
};
const LR_CATEGORIES = { voluntary: 'Tự nguyện', involuntary: 'Không tự nguyện', retire: 'Nghỉ hưu', transfer: 'Chuyển công tác', other: 'Khác' };

function routes(r, ctx, H) {
  const { db, audit } = ctx;
  const { svc, needManage, T } = H;

  function crud(base, table, schema, label, { usedSql, beforeSave } = {}) {
    r.get(`/${base}`, (req, res) => {
      const all = req.query.all === '1' && svc.canManage(req.user);
      res.json(db.all(`SELECT * FROM ${table} WHERE deleted_at IS NULL ${all ? '' : 'AND active = 1'} ORDER BY sort_order, id`).map((x) => ({ ...x, used: usedSql ? db.value(usedSql, x.id, x.name) : 0 })));
    });
    r.post(`/${base}`, ah(async (req, res) => {
      needManage(req);
      const d = validate(req.body, schema);
      if (beforeSave) beforeSave(d);
      if (d.code) d.code = d.code.toUpperCase();
      if (d.code && db.get(`SELECT 1 FROM ${table} WHERE code = ? AND deleted_at IS NULL`, d.code)) throw badRequest(`Mã ${d.code} đã tồn tại`);
      const id = db.insert(table, { ...d, active: d.active === 0 ? 0 : 1, created_at: T(), updated_at: T() });
      audit.log(req, `hrm.${base}.create`, table, id, `Thêm ${label}: ${d.name}`);
      res.json({ id });
    }));
    r.put(`/${base}/:rid`, ah(async (req, res) => {
      needManage(req);
      const row = db.get(`SELECT * FROM ${table} WHERE id = ? AND deleted_at IS NULL`, toInt(req.params.rid));
      if (!row) throw notFound(`Không tìm thấy ${label}`);
      const d = validate(req.body, schema, { partial: true });
      if (beforeSave) beforeSave({ ...row, ...d });
      if (d.code) {
        d.code = d.code.toUpperCase();
        if (db.get(`SELECT 1 FROM ${table} WHERE code = ? AND id <> ? AND deleted_at IS NULL`, d.code, row.id)) throw badRequest(`Mã ${d.code} đã tồn tại`);
      }
      db.tx(() => {
        db.update(table, row.id, { ...d, updated_at: T() });
        // Đổi tên loại hợp đồng → cập nhật trường chữ của hợp đồng đang gắn loại
        if (table === 'hrm_contract_types' && d.name && d.name !== row.name) db.run('UPDATE hrm_contracts SET contract_type = ? WHERE contract_type_id = ?', d.name, row.id);
      });
      audit.log(req, `hrm.${base}.update`, table, row.id, `Sửa ${label}: ${d.name || row.name}`, d);
      res.json({ ok: true });
    }));
    r.delete(`/${base}/:rid`, ah(async (req, res) => {
      needManage(req);
      const row = db.get(`SELECT * FROM ${table} WHERE id = ? AND deleted_at IS NULL`, toInt(req.params.rid));
      if (!row) throw notFound(`Không tìm thấy ${label}`);
      const used = usedSql ? db.value(usedSql, row.id, row.name) : 0;
      if (used) throw badRequest(`${label[0].toUpperCase()}${label.slice(1)} đang được dùng ${used} lần: hãy ngừng sử dụng thay vì xóa`);
      db.update(table, row.id, { deleted_at: T(), updated_at: T() });
      audit.log(req, `hrm.${base}.delete`, table, row.id, `Xóa ${label}: ${row.name}`);
      res.json({ ok: true });
    }));
  }

  crud('contract-types', 'hrm_contract_types', CT_SCHEMA, 'loại hợp đồng', {
    usedSql: 'SELECT COUNT(*) FROM hrm_contracts WHERE deleted_at IS NULL AND (contract_type_id = ? OR (contract_type_id IS NULL AND contract_type = ?))',
    beforeSave: (d) => { if (d.has_term === 0) d.remind_days = 0; },
  });
  crud('leave-reasons', 'hrm_leave_reasons', LR_SCHEMA, 'lý do nghỉ việc', {
    usedSql: 'SELECT COUNT(*) FROM hrm_profiles WHERE leave_reason_id = ? AND ? IS NOT NULL',
  });
  r.get('/leave-reason-categories', (req, res) => res.json(LR_CATEGORIES));
}

module.exports = { routes, LR_CATEGORIES };
